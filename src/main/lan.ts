import dgram from "dgram";

/**
 * LAN party helper: Minecraft announces "Open to LAN" worlds on 224.0.2.60:4445 every 1.5 s
 * ("[MOTD]name[/MOTD][AD]port[/AD]"). We listen and list what's out there.
 */
export interface LanGame { motd: string; host: string; port: number; seen: number }

export class LanWatcher {
  private games = new Map<string, LanGame>();
  private sock: dgram.Socket | null = null;

  start() {
    if (this.sock) return;
    try {
      const s = dgram.createSocket({ type: "udp4", reuseAddr: true });
      s.on("message", (msg, rinfo) => {
        const text = msg.toString("utf8");
        const motd = text.match(/\[MOTD\]([\s\S]*?)\[\/MOTD\]/)?.[1];
        const port = Number(text.match(/\[AD\](\d{1,5})\[\/AD\]/)?.[1]);
        if (!motd || !port || port > 65535) return;
        const clean = motd.replace(/§./g, "").slice(0, 80);
        this.games.set(`${rinfo.address}:${port}`, { motd: clean, host: rinfo.address, port, seen: Date.now() });
      });
      s.on("error", () => this.stop());
      s.bind(4445, () => {
        try {
          s.addMembership("224.0.2.60");
        } catch {
          /* no network */
        }
      });
      this.sock = s;
    } catch {
      this.sock = null;
    }
  }

  stop() {
    try {
      this.sock?.close();
    } catch {
      /* already closed */
    }
    this.sock = null;
  }

  list(): LanGame[] {
    const now = Date.now();
    return [...this.games.values()].filter((g) => now - g.seen < 6000).sort((a, b) => a.motd.localeCompare(b.motd));
  }
}
