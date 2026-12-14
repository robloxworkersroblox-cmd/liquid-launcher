import path from "path";
import fs from "fs";

/**
 * Layout of the launcher's data folder. Shared game files (versions, libraries,
 * assets, Java runtimes) live once at the root; each instance has its own game dir.
 * The root mirrors the vanilla ".minecraft" layout so the Forge/NeoForge installers
 * can install straight into it.
 */
export class Paths {
  constructor(public readonly root: string) {}

  get versions() { return path.join(this.root, "versions"); }
  get libraries() { return path.join(this.root, "libraries"); }
  get assets() { return path.join(this.root, "assets"); }
  get runtime() { return path.join(this.root, "runtime"); }
  get instances() { return path.join(this.root, "instances"); }
  get cache() { return path.join(this.root, "cache"); }
  get settingsFile() { return path.join(this.root, "settings.json"); }

  versionDir(id: string) { return path.join(this.versions, id); }
  versionJson(id: string) { return path.join(this.versions, id, `${id}.json`); }
  versionJar(id: string) { return path.join(this.versions, id, `${id}.jar`); }
  nativesDir(id: string) { return path.join(this.versions, id, "natives"); }
  instanceDir(id: string) { return path.join(this.instances, id); }
  instanceGameDir(id: string) { return path.join(this.instances, id, "minecraft"); }

  ensure() {
    for (const dir of [this.root, this.versions, this.libraries, this.assets, this.runtime, this.instances, this.cache]) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}
