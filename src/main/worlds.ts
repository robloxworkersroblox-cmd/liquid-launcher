import fs from "fs";
import path from "path";
import { execFile } from "child_process";
import AdmZip from "adm-zip";
import { nativeImage } from "electron";
import { Paths } from "./core/paths";
import { Instance } from "./core/instances";
import { cfDownloadAllowed, cfMapFiles, cfPageUrl, getCfMod, searchCfMaps } from "./curseforge";
import { downloadFile } from "./core/http";

/** Worlds tab: the instance's worlds, zip backups of them, and maps from CurseForge. */

// Windows' own tar (bsdtar) makes and reads zip files; another tar on PATH (e.g. Git's) can't.
const TAR = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
const run = (cmd: string, args: string[]) =>
  new Promise<void>((resolve, reject) => execFile(cmd, args, { windowsHide: true, maxBuffer: 1 << 20 }, (err) => (err ? reject(err) : resolve())));

function safeName(name: string) {
  if (!name || name !== path.basename(name) || name.startsWith(".")) throw new Error("Invalid world name");
  return name;
}

function dirSize(dir: string): number {
  let total = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    try {
      total += e.isDirectory() ? dirSize(full) : fs.statSync(full).size;
    } catch {
      /* locked */
    }
  }
  return total;
}

export class Worlds {
  constructor(private paths: Paths) {}

  private saves(inst: Instance) { return path.join(this.paths.instanceGameDir(inst.id), "saves"); }
  private backupDir(inst: Instance, world: string) { return path.join(this.paths.instanceDir(inst.id), "backups", safeName(world)); }

  list(inst: Instance) {
    const dir = this.saves(inst);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, "level.dat")))
      .map((e) => {
        const full = path.join(dir, e.name);
        const icon = path.join(full, "icon.png");
        const img = fs.existsSync(icon) ? nativeImage.createFromPath(icon) : null;
        return {
          name: e.name,
          lastPlayed: fs.statSync(path.join(full, "level.dat")).mtimeMs,
          size: dirSize(full),
          icon: img && !img.isEmpty() ? img.resize({ width: 64 }).toDataURL() : null,
          backups: this.backups(inst, e.name).length,
        };
      })
      .sort((a, b) => b.lastPlayed - a.lastPlayed);
  }

  backups(inst: Instance, world: string) {
    const dir = this.backupDir(inst, world);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((f) => f.endsWith(".zip"))
      .map((f) => ({ file: f, time: fs.statSync(path.join(dir, f)).mtimeMs, size: fs.statSync(path.join(dir, f)).size }))
      .sort((a, b) => b.time - a.time);
  }

  /** Zips a world into the instance's backups folder (Windows' own tar.exe, so big worlds don't fill memory). */
  async backup(inst: Instance, world: string, label = "") {
    safeName(world);
    if (!fs.existsSync(path.join(this.saves(inst), world))) throw new Error("World not found");
    const dir = this.backupDir(inst, world);
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
    const file = path.join(dir, `${stamp}${label ? `-${label}` : ""}.zip`);
    await run(TAR, ["-a", "-c", "-f", file, "-C", this.saves(inst), world]);
    return path.basename(file);
  }

  /** Auto backups keep the newest 5 per world. */
  async autoBackupAll(inst: Instance) {
    for (const w of this.list(inst)) {
      await this.backup(inst, w.name, "auto");
      const autos = this.backups(inst, w.name).filter((b) => b.file.endsWith("-auto.zip"));
      for (const old of autos.slice(5)) fs.rmSync(path.join(this.backupDir(inst, w.name), old.file), { force: true });
    }
  }

  /** Puts a backup back. The current world is backed up first, so nothing is lost. */
  async restore(inst: Instance, world: string, file: string) {
    const zip = path.join(this.backupDir(inst, world), safeName(file));
    if (!fs.existsSync(zip)) throw new Error("Backup not found");
    const current = path.join(this.saves(inst), safeName(world));
    if (fs.existsSync(current)) {
      await this.backup(inst, world, "before-restore");
      fs.rmSync(current, { recursive: true, force: true });
    }
    fs.mkdirSync(this.saves(inst), { recursive: true });
    await run(TAR, ["-x", "-f", zip, "-C", this.saves(inst)]);
  }

  deleteBackup(inst: Instance, world: string, file: string) {
    fs.rmSync(path.join(this.backupDir(inst, world), safeName(file)), { force: true });
  }

  openBackups(inst: Instance, world: string) {
    const dir = this.backupDir(inst, world);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  // ---------- Maps (CurseForge "Worlds") ----------

  searchMaps(query: string) {
    return searchCfMaps(query);
  }

  /** Downloads a map into saves. Maps whose authors only allow curseforge.com open there instead. */
  async installMap(inst: Instance, modId: number): Promise<{ installed?: string; manual?: string }> {
    const mod = await getCfMod(modId);
    const files = await cfMapFiles(modId);
    const file = files[0];
    if (!file) throw new Error("This map has no files");
    if (!cfDownloadAllowed(mod, file)) return { manual: cfPageUrl("mod", mod, file.id).replace("/mc-mods/", "/worlds/") };
    const tmp = path.join(this.paths.cache, `map-${file.id}.zip`);
    try {
      await downloadFile({ url: file.downloadUrl, dest: tmp, size: file.fileLength });
      const zip = new AdmZip(tmp);
      const names = zip.getEntries().map((e) => e.entryName.replace(/\\/g, "/"));
      const saves = this.saves(inst);
      fs.mkdirSync(saves, { recursive: true });
      // level.dat either at the top of the zip, or inside one folder.
      const levelDat = names.filter((n) => /(^|\/)level\.dat$/.test(n)).sort((a, b) => a.length - b.length)[0];
      if (!levelDat) throw new Error("This download isn't a Minecraft world");
      const prefix = levelDat.slice(0, -"level.dat".length);
      let name = (prefix.replace(/\/$/, "").split("/").pop() || mod.name).replace(/[<>:"/\\|?*]+/g, "").trim() || "Map";
      while (fs.existsSync(path.join(saves, name))) name += " (2)";
      const dest = path.join(saves, name);
      for (const e of zip.getEntries()) {
        const rel = e.entryName.replace(/\\/g, "/");
        if (!rel.startsWith(prefix) || e.isDirectory) continue;
        const out = path.resolve(dest, rel.slice(prefix.length));
        if (!out.startsWith(dest + path.sep)) continue; // never write outside the world folder
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, e.getData());
      }
      return { installed: name };
    } finally {
      fs.rmSync(tmp, { force: true }); // the world itself is the installed copy; no CurseForge file is kept
    }
  }
}
