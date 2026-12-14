import crypto from "crypto";
import dns from "dns/promises";
import fs from "fs";
import net from "net";
import path from "path";
import { Paths } from "./core/paths";

/*
 * Saved servers and the Minecraft "Server List Ping": the same status request the game's
 * multiplayer screen sends (handshake → status request → JSON with players, MOTD, icon),
 * followed by a ping/pong to measure latency.
 */

export interface SavedServer {
  id: string;
  name: string;
  address: string; // host or host:port
  instanceId?: string; // instance to play it with
}

export interface ServerStatus {
  online: boolean;
  latency?: number;
  players?: { online: number; max: number };
  version?: string;
  motd?: string;
  favicon?: string; // data:image/png;base64,...
  error?: string;
}

export class ServerStore {
  private file: string;
  constructor(paths: Paths) {
    this.file = path.join(paths.root, "servers.json");
  }
  list(): SavedServer[] {
    try {
      return JSON.parse(fs.readFileSync(this.file, "utf8"));
    } catch {
      return [];
    }
  }
  private write(list: SavedServer[]) {
    fs.writeFileSync(this.file, JSON.stringify(list, null, 2));
  }
  save(server: Partial<SavedServer> & { name: string; address: string }): SavedServer {
    const name = server.name.trim().slice(0, 48);
    const address = server.address.trim();
    if (!address || /\s/.test(address)) throw new Error("Invalid server address");
    const list = this.list();
    const existing = server.id ? list.find((s) => s.id === server.id) : undefined;
    const next: SavedServer = { id: existing?.id ?? crypto.randomBytes(4).toString("hex"), name: name || address, address, instanceId: server.instanceId };
    this.write(existing ? list.map((s) => (s.id === next.id ? next : s)) : [...list, next]);
    return next;
  }
  remove(id: string) {
    this.write(this.list().filter((s) => s.id !== id));
  }
  get(id: string): SavedServer | undefined {
    return this.list().find((s) => s.id === id);
  }
}

/** "host", "host:port" or "[v6]:port" → host/port, following the _minecraft._tcp SRV record when no port is given. */
export async function resolveAddress(address: string): Promise<{ host: string; port: number }> {
  const m = address.trim().match(/^\[?([^\]]+?)\]?(?::(\d+))?$/);
  if (!m) throw new Error("Invalid server address");
  const host = m[1];
  if (m[2]) return { host, port: Number(m[2]) };
  if (!net.isIP(host)) {
    try {
      const [srv] = await dns.resolveSrv(`_minecraft._tcp.${host}`);
      if (srv) return { host: srv.name, port: srv.port };
    } catch {
      /* no SRV record: default port */
    }
  }
  return { host, port: 25565 };
}

// ---------- protocol helpers ----------

function varint(n: number): Buffer {
  const out: number[] = [];
  do {
    let b = n & 0x7f;
    n >>>= 7;
    if (n) b |= 0x80;
    out.push(b);
  } while (n);
  return Buffer.from(out);
}
function readVarint(buf: Buffer, offset: number): [value: number, next: number] | null {
  let value = 0;
  for (let i = 0; i < 5; i++) {
    if (offset + i >= buf.length) return null;
    const b = buf[offset + i];
    value |= (b & 0x7f) << (7 * i);
    if (!(b & 0x80)) return [value, offset + i + 1];
  }
  throw new Error("Bad response from server");
}
const mcString = (s: string) => {
  const b = Buffer.from(s, "utf8");
  return Buffer.concat([varint(b.length), b]);
};
const packet = (id: number, payload: Buffer) => {
  const body = Buffer.concat([varint(id), payload]);
  return Buffer.concat([varint(body.length), body]);
};

/** Flattens a chat component (string or {text, extra}) to plain text without § colour codes. */
function chatText(c: unknown): string {
  if (typeof c === "string") return c;
  if (!c || typeof c !== "object") return "";
  const o = c as { text?: string; extra?: unknown[]; translate?: string };
  return (o.text ?? o.translate ?? "") + (o.extra ?? []).map(chatText).join("");
}
const stripCodes = (s: string) => s.replace(/§./g, "").replace(/\s+\n/g, "\n").trim();

export async function pingServer(address: string, timeoutMs = 5000): Promise<ServerStatus> {
  let host: string, port: number;
  try {
    ({ host, port } = await resolveAddress(address));
  } catch (e) {
    return { online: false, error: (e as Error).message };
  }

  return new Promise<ServerStatus>((resolve) => {
    const socket = net.createConnection({ host, port });
    let buf = Buffer.alloc(0);
    let status: ServerStatus | null = null;
    let pingSent = 0;
    const requestSent = { t: 0 };
    const finish = (r: ServerStatus) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(r);
    };
    const timer = setTimeout(() => finish(status ?? { online: false, error: "timeout" }), timeoutMs);

    socket.on("connect", () => {
      const handshake = Buffer.concat([varint(767), mcString(host), Buffer.from([port >> 8, port & 0xff]), varint(1)]);
      socket.write(packet(0x00, handshake));
      requestSent.t = Date.now();
      socket.write(packet(0x00, Buffer.alloc(0)));
    });
    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      try {
        for (;;) {
          const len = readVarint(buf, 0);
          if (!len || buf.length < len[1] + len[0]) return;
          const body = buf.subarray(len[1], len[1] + len[0]);
          buf = buf.subarray(len[1] + len[0]);
          const id = readVarint(body, 0)!;
          if (id[0] === 0x00 && !status) {
            const sl = readVarint(body, id[1])!;
            const json = JSON.parse(body.subarray(sl[1], sl[1] + sl[0]).toString("utf8"));
            status = {
              online: true,
              latency: Date.now() - requestSent.t,
              players: json.players ? { online: json.players.online ?? 0, max: json.players.max ?? 0 } : undefined,
              version: json.version?.name,
              motd: stripCodes(chatText(json.description)),
              favicon: typeof json.favicon === "string" && json.favicon.startsWith("data:image/") ? json.favicon : undefined,
            };
            pingSent = Date.now();
            const payload = Buffer.alloc(8);
            payload.writeBigInt64BE(BigInt(pingSent));
            socket.write(packet(0x01, payload));
          } else if (id[0] === 0x01 && status) {
            finish({ ...status, latency: Date.now() - pingSent });
            return;
          }
        }
      } catch {
        finish(status ?? { online: false, error: "bad response" });
      }
    });
    socket.on("error", (e: NodeJS.ErrnoException) => finish(status ?? { online: false, error: e.code ?? e.message }));
    socket.on("close", () => finish(status ?? { online: false, error: "closed" }));
  });
}
