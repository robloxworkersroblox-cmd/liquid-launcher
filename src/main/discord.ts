import crypto from "crypto";
import net from "net";
import os from "os";
import path from "path";

/*
 * Discord Rich Presence over Discord's local IPC pipe (the same channel the official
 * SDKs use): frames of [opcode int32 LE][length int32 LE][JSON]. Opcode 0 = handshake,
 * 1 = command. If Discord isn't running, everything quietly does nothing.
 */

const ICON_URL = "https://raw.githubusercontent.com/robloxworkersroblox-cmd/liquid-launcher/main/build/icon.png";
const DOWNLOAD_URL = "https://github.com/robloxworkersroblox-cmd/liquid-launcher/releases/latest";

export interface Presence {
  details: string; // first line, e.g. "Minecraft 1.21.4 · Fabric"
  state?: string; // second line, e.g. "On play.example.net"
  startedAt: number; // ms epoch
}

function pipePath(i: number): string {
  if (process.platform === "win32") return `\\\\?\\pipe\\discord-ipc-${i}`;
  const dir = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || process.env.TEMP || os.tmpdir();
  return path.join(dir, `discord-ipc-${i}`);
}

export class DiscordPresence {
  private socket: net.Socket | null = null;
  private ready = false;
  private connecting: Promise<boolean> | null = null;
  private wanted: Presence | null = null;

  constructor(private clientId: string) {}

  get available() {
    return !!this.clientId;
  }

  private frame(op: number, data: unknown): Buffer {
    const json = Buffer.from(JSON.stringify(data), "utf8");
    const header = Buffer.alloc(8);
    header.writeInt32LE(op, 0);
    header.writeInt32LE(json.length, 4);
    return Buffer.concat([header, json]);
  }

  private tryPipe(i: number): Promise<net.Socket | null> {
    return new Promise((resolve) => {
      const s = net.createConnection(pipePath(i));
      const fail = () => {
        s.destroy();
        resolve(null);
      };
      s.once("connect", () => {
        s.off("error", fail);
        resolve(s);
      });
      s.once("error", fail);
    });
  }

  private async connect(): Promise<boolean> {
    if (this.ready) return true;
    if (this.connecting) return this.connecting;
    this.connecting = (async () => {
      for (let i = 0; i < 10; i++) {
        const s = await this.tryPipe(i);
        if (!s) continue;
        const ok = await new Promise<boolean>((resolve) => {
          const timer = setTimeout(() => resolve(false), 3000);
          s.once("data", (buf: Buffer) => {
            clearTimeout(timer);
            // The first reply to a good handshake is a DISPATCH/READY event.
            try {
              resolve(JSON.parse(buf.subarray(8).toString("utf8")).evt === "READY");
            } catch {
              resolve(false);
            }
          });
          s.write(this.frame(0, { v: 1, client_id: this.clientId }));
        });
        if (!ok) {
          s.destroy();
          continue;
        }
        this.socket = s;
        this.ready = true;
        s.on("data", () => {}); // ignore replies
        s.on("error", () => this.reset());
        s.on("close", () => this.reset());
        return true;
      }
      return false;
    })();
    const ok = await this.connecting;
    this.connecting = null;
    return ok;
  }

  private reset() {
    this.socket?.destroy();
    this.socket = null;
    this.ready = false;
  }

  private send(activity: object | null) {
    this.socket?.write(
      this.frame(1, { cmd: "SET_ACTIVITY", args: { pid: process.pid, activity }, nonce: crypto.randomUUID() }),
    );
  }

  /** Shows (or with null, clears) what the player is doing. Safe to call any time. */
  async set(presence: Presence | null): Promise<void> {
    this.wanted = presence;
    if (!this.available) return;
    if (!(await this.connect())) return;
    const p = this.wanted;
    if (!p) {
      this.send(null);
      return;
    }
    this.send({
      details: p.details.slice(0, 128),
      state: p.state?.slice(0, 128),
      timestamps: { start: Math.floor(p.startedAt / 1000) },
      assets: { large_image: ICON_URL, large_text: "Liquid Launcher" },
      buttons: [{ label: "Get Liquid Launcher", url: DOWNLOAD_URL }],
      instance: false,
    });
  }

  dispose() {
    if (this.ready) this.send(null);
    this.reset();
  }
}
