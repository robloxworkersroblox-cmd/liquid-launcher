import fs from "fs";
import path from "path";
import { sha1File } from "./core/http";
import { Instance } from "./core/instances";
import { ContentManager } from "./modrinth";
import { ManualFile } from "./modpacks";

/**
 * For CurseForge files the user has to download by hand: watches the Downloads folder and,
 * when a file with the expected size and SHA-1 shows up, copies it into the right instance.
 * The user downloads from the official page themselves; this only saves them the folders.
 */
export class DownloadWatcher {
  private pending: { instance: Instance; file: ManualFile }[] = [];
  private timer: NodeJS.Timeout | null = null;
  private seen = new Map<string, string>(); // path → "size:mtime" already checked

  constructor(private dir: string, private content: ContentManager, private found: (instanceId: string, name: string, left: number) => void) {}

  add(instance: Instance, files: ManualFile[]) {
    for (const file of files) if (file.sha1) this.pending.push({ instance, file });
    if (this.pending.length && !this.timer) this.timer = setInterval(() => this.scan(), 2000);
    this.scan();
  }

  private scan() {
    if (!this.pending.length) return this.stop();
    let names: string[];
    try {
      names = fs.readdirSync(this.dir);
    } catch {
      return;
    }
    const sizes = new Set(this.pending.map((p) => p.file.size));
    for (const name of names) {
      if (!/\.(jar|zip)$/i.test(name)) continue;
      const full = path.join(this.dir, name);
      let st: fs.Stats;
      try {
        st = fs.statSync(full);
      } catch {
        continue;
      }
      const key = `${st.size}:${st.mtimeMs}`;
      if (!st.isFile() || !sizes.has(st.size) || this.seen.get(full) === key) continue;
      this.seen.set(full, key);
      let hash: string;
      try {
        hash = sha1File(full);
      } catch {
        continue;
      }
      for (const p of this.pending.filter((x) => x.file.sha1 === hash)) {
        try {
          const dir = this.content.folder(p.instance, p.file.type);
          fs.mkdirSync(dir, { recursive: true });
          fs.copyFileSync(full, path.join(dir, p.file.fileName));
          this.content.recordCurseForge(p.instance, p.file.type, p.file.fileName, p.file.modId, p.file.fileId);
        } catch {
          continue;
        }
        this.pending = this.pending.filter((x) => x !== p);
        this.found(p.instance.id, p.file.name, this.pending.filter((x) => x.instance.id === p.instance.id).length);
      }
    }
  }

  private stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
