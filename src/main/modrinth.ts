import fs from "fs";
import path from "path";
import { Paths } from "./core/paths";
import { downloadFile } from "./core/http";
import { Instance, LoaderType } from "./core/instances";

const API = "https://api.modrinth.com/v2";
// Modrinth asks API clients to identify themselves with a descriptive User-Agent.
const HEADERS = { "User-Agent": "LiquidLauncher/0.1 (Minecraft launcher)" };

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: HEADERS });
  if (res.status === 429) throw new Error("Modrinth rate limit reached, try again in a minute");
  if (!res.ok) throw new Error(`Modrinth request failed: ${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

/** Modrinth loader names an instance can use. Quilt runs most Fabric mods too. */
export function modLoadersFor(loader: LoaderType): string[] {
  switch (loader) {
    case "fabric": return ["fabric"];
    case "quilt": return ["quilt", "fabric"];
    case "forge": return ["forge"];
    case "neoforge": return ["neoforge"];
    default: return [];
  }
}

export interface SearchHit {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  downloads: number;
  icon_url?: string | null;
  categories: string[];
  date_modified: string;
}

export interface SearchParams {
  query: string;
  sort: "relevance" | "downloads" | "updated" | "newest" | "follows";
  offset: number;
}

export async function searchMods(instance: Instance, params: SearchParams) {
  const loaders = modLoadersFor(instance.loader);
  if (!loaders.length) throw new Error("Vanilla instances can't load mods. Edit the instance and pick a mod loader.");
  const facets = [
    ["project_type:mod"],
    loaders.map((l) => `categories:${l}`),
    [`versions:${instance.mcVersion}`],
  ];
  const qs = new URLSearchParams({
    query: params.query,
    facets: JSON.stringify(facets),
    index: params.sort,
    offset: String(params.offset),
    limit: "20",
  });
  return get<{ hits: SearchHit[]; total_hits: number; offset: number }>(`${API}/search?${qs}`);
}

interface MrVersion {
  id: string;
  project_id: string;
  name: string;
  version_number: string;
  version_type: "release" | "beta" | "alpha";
  loaders: string[];
  game_versions: string[];
  files: { url: string; filename: string; primary: boolean; size: number; hashes: { sha1: string } }[];
  dependencies: { project_id?: string | null; version_id?: string | null; dependency_type: string }[];
}

interface MrProject {
  id: string;
  title: string;
  icon_url?: string | null;
}

/** What we know about a mod file we installed from Modrinth. Stored next to the instance. */
export interface IndexEntry {
  projectId: string;
  versionId: string;
  title: string;
  versionNumber: string;
  iconUrl?: string | null;
  dependency?: boolean; // installed automatically as a dependency
}

export interface InstalledMod {
  filename: string; // without ".disabled"
  enabled: boolean;
  size: number;
  meta?: IndexEntry;
}

export class ModManager {
  constructor(private paths: Paths) {}

  searchFor(instance: Instance, params: SearchParams) {
    return searchMods(instance, params);
  }

  private modsDir(id: string) { return path.join(this.paths.instanceGameDir(id), "mods"); }
  private indexFile(id: string) { return path.join(this.paths.instanceDir(id), "mods.json"); }

  private readIndex(id: string): Record<string, IndexEntry> {
    try { return JSON.parse(fs.readFileSync(this.indexFile(id), "utf8")); } catch { return {}; }
  }
  private writeIndex(id: string, index: Record<string, IndexEntry>) {
    fs.writeFileSync(this.indexFile(id), JSON.stringify(index, null, 2));
  }

  private safeName(filename: string): string {
    if (!filename || filename !== path.basename(filename) || !filename.endsWith(".jar")) {
      throw new Error("Invalid mod file name");
    }
    return filename;
  }

  list(instance: Instance): InstalledMod[] {
    const dir = this.modsDir(instance.id);
    if (!fs.existsSync(dir)) return [];
    const index = this.readIndex(instance.id);
    const mods: InstalledMod[] = [];
    for (const file of fs.readdirSync(dir)) {
      const enabled = file.endsWith(".jar");
      if (!enabled && !file.endsWith(".jar.disabled")) continue;
      const filename = enabled ? file : file.slice(0, -".disabled".length);
      mods.push({ filename, enabled, size: fs.statSync(path.join(dir, file)).size, meta: index[filename] });
    }
    return mods.sort((a, b) => (a.meta?.title ?? a.filename).localeCompare(b.meta?.title ?? b.filename));
  }

  /** Project ids already installed, so the browser can show "Installed". */
  installedProjects(instance: Instance): string[] {
    const files = new Set(this.list(instance).map((m) => m.filename));
    return Object.entries(this.readIndex(instance.id))
      .filter(([file]) => files.has(file))
      .map(([, e]) => e.projectId);
  }

  setEnabled(instance: Instance, filename: string, enabled: boolean) {
    const dir = this.modsDir(instance.id);
    const jar = path.join(dir, this.safeName(filename));
    const off = `${jar}.disabled`;
    if (enabled && fs.existsSync(off)) fs.renameSync(off, jar);
    if (!enabled && fs.existsSync(jar)) fs.renameSync(jar, off);
  }

  remove(instance: Instance, filename: string) {
    const jar = path.join(this.modsDir(instance.id), this.safeName(filename));
    fs.rmSync(jar, { force: true });
    fs.rmSync(`${jar}.disabled`, { force: true });
    const index = this.readIndex(instance.id);
    delete index[filename];
    this.writeIndex(instance.id, index);
  }

  /** Newest compatible version of a project, preferring full releases over betas. */
  private async bestVersion(instance: Instance, projectId: string): Promise<MrVersion | null> {
    const qs = new URLSearchParams({
      loaders: JSON.stringify(modLoadersFor(instance.loader)),
      game_versions: JSON.stringify([instance.mcVersion]),
    });
    const versions = await get<MrVersion[]>(`${API}/project/${encodeURIComponent(projectId)}/version?${qs}`);
    return versions.find((v) => v.version_type === "release") ?? versions[0] ?? null;
  }

  /**
   * Installs a project and, recursively, its required dependencies. Replaces an older
   * file of the same project. Returns the titles installed.
   */
  async install(instance: Instance, projectId: string, log: (msg: string) => void): Promise<string[]> {
    const installed: string[] = [];
    const seen = new Set<string>();
    const index = this.readIndex(instance.id);
    const present = new Set(this.installedProjects(instance));

    const installOne = async (pid: string, versionId: string | null, asDependency: boolean) => {
      if (seen.has(pid)) return;
      seen.add(pid);
      if (asDependency && present.has(pid)) return; // keep whatever version the user already has

      const version = versionId
        ? await get<MrVersion>(`${API}/version/${encodeURIComponent(versionId)}`)
        : await this.bestVersion(instance, pid);
      if (!version) {
        const msg = `No version of ${pid} for ${instance.loader} ${instance.mcVersion}`;
        if (asDependency) { log(`Skipped dependency: ${msg}`); return; }
        throw new Error(msg);
      }
      const project = await get<MrProject>(`${API}/project/${encodeURIComponent(version.project_id)}`);
      const file = version.files.find((f) => f.primary) ?? version.files[0];
      if (!file) throw new Error(`${project.title} ${version.version_number} has no downloadable file`);
      const filename = this.safeName(file.filename);

      // Remove an older file of the same project first.
      for (const [oldFile, entry] of Object.entries(index)) {
        if (entry.projectId === version.project_id && oldFile !== filename) {
          this.remove(instance, oldFile);
          delete index[oldFile];
        }
      }

      log(`Downloading ${project.title} ${version.version_number}`);
      const dest = path.join(this.modsDir(instance.id), filename);
      fs.rmSync(`${dest}.disabled`, { force: true }); // installing again re-enables it
      await downloadFile({
        url: file.url,
        dest,
        sha1: file.hashes.sha1,
        size: file.size,
      });
      index[filename] = {
        projectId: version.project_id,
        versionId: version.id,
        title: project.title,
        versionNumber: version.version_number,
        iconUrl: project.icon_url,
        dependency: asDependency || undefined,
      };
      this.writeIndex(instance.id, index);
      installed.push(project.title);

      for (const dep of version.dependencies) {
        if (dep.dependency_type !== "required") continue;
        if (dep.project_id) await installOne(dep.project_id, dep.version_id ?? null, true);
        else if (dep.version_id) {
          const v = await get<MrVersion>(`${API}/version/${encodeURIComponent(dep.version_id)}`);
          await installOne(v.project_id, v.id, true);
        }
      }
    };

    await installOne(projectId, null, false);
    return installed;
  }

  /** Checks Modrinth for newer compatible versions of installed mods. */
  async checkUpdates(instance: Instance): Promise<Record<string, string>> {
    const updates: Record<string, string> = {};
    const index = this.readIndex(instance.id);
    await Promise.all(
      Object.entries(index).map(async ([file, entry]) => {
        try {
          const best = await this.bestVersion(instance, entry.projectId);
          if (best && best.id !== entry.versionId) updates[file] = best.version_number;
        } catch {
          /* ignore single failures */
        }
      }),
    );
    return updates;
  }

  async update(instance: Instance, filename: string, log: (msg: string) => void) {
    const entry = this.readIndex(instance.id)[this.safeName(filename)];
    if (!entry) throw new Error("This mod wasn't installed from Modrinth");
    const wasEnabled = this.list(instance).find((m) => m.filename === filename)?.enabled ?? true;
    // Installing again fetches the newest compatible version and replaces the old file.
    await this.install(instance, entry.projectId, log);
    const fresh = Object.entries(this.readIndex(instance.id)).find(([, e]) => e.projectId === entry.projectId);
    if (fresh) {
      if (entry.dependency) {
        const index = this.readIndex(instance.id);
        index[fresh[0]].dependency = true;
        this.writeIndex(instance.id, index);
      }
      if (!wasEnabled) this.setEnabled(instance, fresh[0], false);
    }
  }
}
