import fs from "fs";
import path from "path";
import { Paths } from "./core/paths";
import { downloadFile, sha1File } from "./core/http";
import { Instance, LoaderType } from "./core/instances";
import {
  bestCfFile, cfDownloadAllowed, cfIdOf, cfPageUrl, cfSha1, CfSearchHit, getCfFiles, getCfMod, getCfMods, isCurseForgeId,
  searchCurseForge,
} from "./curseforge";

export const API = "https://api.modrinth.com/v2";
// Modrinth asks API clients to identify themselves with a descriptive User-Agent.
export const HEADERS = { "User-Agent": "LiquidLauncher/0.5 (Minecraft launcher)" };

export async function mrGet<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: HEADERS });
  if (res.status === 429) throw new Error("Modrinth rate limit reached, try again in a minute");
  if (!res.ok) throw new Error(`Modrinth request failed: ${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

async function mrPost<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { ...HEADERS, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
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

/** The kinds of content an instance can have, and where each lives in the game folder. */
export type ContentType = "mod" | "resourcepack" | "shader";
const TYPES: Record<ContentType, { dir: string; index: string; exts: string[] }> = {
  mod: { dir: "mods", index: "mods.json", exts: [".jar"] },
  resourcepack: { dir: "resourcepacks", index: "resourcepacks.json", exts: [".zip"] },
  shader: { dir: "shaderpacks", index: "shaderpacks.json", exts: [".zip"] },
};
export const CONTENT_TYPES = Object.keys(TYPES) as ContentType[];
export const contentDirName = (type: ContentType) => TYPES[type].dir;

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
  /** Where CurseForge results continue from (each site pages separately). */
  cfOffset?: number;
  /** Modrinth category (adventure, technology, …); CurseForge results are left out while one is picked. */
  category?: string;
}

/** A page of the combined Catalog: Modrinth and CurseForge results mixed together. */
export interface CatalogPage {
  hits: ((SearchHit & { source: "modrinth" }) | CfSearchHit)[];
  total_hits: number;
  next: { offset: number; cfOffset: number };
  hasMore: boolean;
  curseforge: boolean; // whether CurseForge answered this time
}

const normTitle = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

export function searchQuery(facets: string[][], params: SearchParams) {
  return new URLSearchParams({
    query: params.query,
    facets: JSON.stringify(facets),
    index: params.sort,
    offset: String(params.offset),
    limit: "20",
  });
}

export async function searchContent(instance: Instance, type: ContentType, params: SearchParams) {
  const version = [`versions:${instance.mcVersion}`];
  let facets: string[][];
  if (type === "mod") {
    const loaders = modLoadersFor(instance.loader);
    if (!loaders.length) throw new Error("Vanilla instances can't load mods. Edit the instance and pick a mod loader.");
    facets = [["project_type:mod"], loaders.map((l) => `categories:${l}`), version];
    if (params.category && /^[a-z-]+$/.test(params.category)) facets.push([`categories:${params.category}`]);
  } else if (type === "shader") {
    if (instance.loader === "vanilla") throw new Error("Shaders need a mod loader. Edit the instance and pick Fabric, Quilt, Forge or NeoForge.");
    facets = [["project_type:shader"], version];
  } else {
    facets = [["project_type:resourcepack"], version];
  }
  return mrGet<{ hits: SearchHit[]; total_hits: number; offset: number }>(`${API}/search?${searchQuery(facets, params)}`);
}

export interface MrVersion {
  id: string;
  project_id: string;
  name: string;
  version_number: string;
  version_type: "release" | "beta" | "alpha";
  loaders: string[];
  game_versions: string[];
  date_published?: string;
  files: { url: string; filename: string; primary: boolean; size: number; hashes: { sha1: string; sha512?: string } }[];
  dependencies: { project_id?: string | null; version_id?: string | null; dependency_type: string }[];
}

interface MrProject {
  id: string;
  title: string;
  icon_url?: string | null;
}

/**
 * What we know about an installed file. Stored next to the instance, one index per type.
 * Modrinth entries keep their title/version/icon. CurseForge entries keep only ids
 * (CurseForge doesn't allow caching its data): the rest is fetched live in listLive().
 */
export interface IndexEntry {
  projectId: string;
  versionId: string;
  title?: string;
  versionNumber?: string;
  iconUrl?: string | null;
  dependency?: boolean; // installed automatically as a dependency
  source?: "curseforge"; // absent = Modrinth
  // Live-only (never saved): author and official page, for attribution.
  author?: string;
  pageUrl?: string;
}

export interface InstalledItem {
  filename: string; // without ".disabled"
  enabled: boolean;
  size: number;
  meta?: IndexEntry;
}

/** Something that has to be downloaded by hand from CurseForge (its author disallows other launchers). */
export interface ManualDownload {
  name: string;
  url: string;
}

export interface InstallResult {
  installed: string[];
  manual: ManualDownload[];
}

/** CurseForge entries are reduced to ids before saving (and when read, in case an older version saved more). */
function idsOnly(e: IndexEntry): IndexEntry {
  return e.source === "curseforge"
    ? { projectId: e.projectId, versionId: e.versionId, source: "curseforge", ...(e.dependency ? { dependency: true } : {}) }
    : e;
}

const SHADER_LOADER: Partial<Record<LoaderType, string>> = { fabric: "iris", quilt: "iris", neoforge: "iris", forge: "oculus" };

export class ContentManager {
  private slugIds = new Map<string, string>();

  constructor(private paths: Paths) {}

  /** Catalog search: both sites at once, interleaved, with CurseForge duplicates of Modrinth projects dropped. */
  async search(instance: Instance, type: ContentType, params: SearchParams): Promise<CatalogPage> {
    const cfOffset = params.cfOffset ?? 0;
    const [mr, cfr] = await Promise.all([
      searchContent(instance, type, params),
      params.category ? Promise.resolve(null) : searchCurseForge(instance, type, { ...params, offset: cfOffset }),
    ]);
    const mrHits = mr.hits.map((h) => ({ ...h, source: "modrinth" as const }));
    const seen = new Set(mrHits.map((h) => normTitle(h.title)));
    const cfHits = (cfr?.hits ?? []).filter((h) => !seen.has(normTitle(h.title)));
    const hits: CatalogPage["hits"] = [];
    for (let i = 0; i < Math.max(mrHits.length, cfHits.length); i++) {
      if (mrHits[i]) hits.push(mrHits[i]);
      if (cfHits[i]) hits.push(cfHits[i]);
    }
    const mrMore = params.offset + mr.hits.length < mr.total_hits;
    const cfMore = !!cfr && cfOffset + cfr.hits.length < cfr.total;
    return {
      hits,
      total_hits: mr.total_hits + (cfr?.total ?? 0),
      next: { offset: params.offset + mr.hits.length, cfOffset: cfOffset + (cfr?.hits.length ?? 0) },
      hasMore: mrMore || cfMore,
      curseforge: !!cfr,
    };
  }

  private dir(id: string, type: ContentType) { return path.join(this.paths.instanceGameDir(id), TYPES[type].dir); }
  folder(instance: Instance, type: ContentType) { return this.dir(instance.id, type); }

  /** Remembers that a file came from CurseForge (ids only, as CurseForge's terms require). */
  recordCurseForge(instance: Instance, type: ContentType, filename: string, modId: number, fileId: number) {
    const index = this.readIndex(instance.id, type);
    index[this.safeName(type, filename)] = { projectId: `cf:${modId}`, versionId: String(fileId), source: "curseforge" };
    this.writeIndex(instance.id, type, index);
  }

  /** Copies a file the user opened into the instance (replacing a file of the same name, enabled or not). */
  importFile(instance: Instance, type: ContentType, src: string): string {
    const filename = this.safeName(type, path.basename(src));
    const dir = this.dir(instance.id, type);
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, filename);
    fs.rmSync(`${dest}.disabled`, { force: true });
    if (path.resolve(src) !== path.resolve(dest)) fs.copyFileSync(src, dest);
    const index = this.readIndex(instance.id, type);
    if (index[filename]) {
      delete index[filename]; // a different file now: identify() will look it up again
      this.writeIndex(instance.id, type, index);
    }
    return filename;
  }
  private indexFile(id: string, type: ContentType) { return path.join(this.paths.instanceDir(id), TYPES[type].index); }

  private readIndex(id: string, type: ContentType): Record<string, IndexEntry> {
    try {
      const raw = JSON.parse(fs.readFileSync(this.indexFile(id, type), "utf8")) as Record<string, IndexEntry>;
      return Object.fromEntries(Object.entries(raw).map(([k, e]) => [k, idsOnly(e)]));
    } catch {
      return {};
    }
  }
  private writeIndex(id: string, type: ContentType, index: Record<string, IndexEntry>) {
    const clean = Object.fromEntries(Object.entries(index).map(([k, e]) => [k, idsOnly(e)]));
    fs.writeFileSync(this.indexFile(id, type), JSON.stringify(clean, null, 2));
  }

  /** The installed list with CurseForge names, authors, versions, icons and pages fetched live. */
  async listLive(instance: Instance, type: ContentType): Promise<InstalledItem[]> {
    const items = this.list(instance, type);
    const cf = items.filter((i) => i.meta?.source === "curseforge");
    if (!cf.length) return items;
    try {
      const [mods, files] = await Promise.all([
        getCfMods([...new Set(cf.map((i) => cfIdOf(i.meta!.projectId)))]),
        getCfFiles(cf.map((i) => Number(i.meta!.versionId)).filter(Boolean)),
      ]);
      const modById = new Map(mods.map((m) => [m.id, m]));
      const fileById = new Map(files.map((f) => [f.id, f]));
      for (const item of cf) {
        const mod = modById.get(cfIdOf(item.meta!.projectId));
        const file = fileById.get(Number(item.meta!.versionId));
        if (!mod) continue;
        item.meta = {
          ...item.meta!,
          title: mod.name,
          author: mod.authors?.[0]?.name,
          iconUrl: mod.logo?.thumbnailUrl ?? null,
          versionNumber: file?.displayName,
          pageUrl: cfPageUrl(type, mod),
        };
      }
    } catch {
      /* offline: show file names */
    }
    return items.sort((a, b) => (a.meta?.title ?? a.filename).localeCompare(b.meta?.title ?? b.filename));
  }

  private safeName(type: ContentType, filename: string): string {
    if (!filename || filename !== path.basename(filename) || !TYPES[type].exts.some((e) => filename.toLowerCase().endsWith(e))) {
      throw new Error("Invalid file name");
    }
    return filename;
  }

  list(instance: Instance, type: ContentType): InstalledItem[] {
    const dir = this.dir(instance.id, type);
    if (!fs.existsSync(dir)) return [];
    const index = this.readIndex(instance.id, type);
    const items: InstalledItem[] = [];
    for (const file of fs.readdirSync(dir)) {
      const lower = file.toLowerCase();
      const ext = TYPES[type].exts.find((e) => lower.endsWith(e) || lower.endsWith(`${e}.disabled`));
      if (!ext) continue;
      const full = path.join(dir, file);
      if (!fs.statSync(full).isFile()) continue; // folder-style resource packs aren't managed here
      const enabled = !lower.endsWith(".disabled");
      const filename = enabled ? file : file.slice(0, -".disabled".length);
      items.push({ filename, enabled, size: fs.statSync(full).size, meta: index[filename] });
    }
    return items.sort((a, b) => (a.meta?.title ?? a.filename).localeCompare(b.meta?.title ?? b.filename));
  }

  /** Project ids already installed, so the browser can show "Installed". */
  installedProjects(instance: Instance, type: ContentType): string[] {
    const files = new Set(this.list(instance, type).map((m) => m.filename));
    return Object.entries(this.readIndex(instance.id, type))
      .filter(([file]) => files.has(file))
      .map(([, e]) => e.projectId);
  }

  setEnabled(instance: Instance, type: ContentType, filename: string, enabled: boolean) {
    const file = path.join(this.dir(instance.id, type), this.safeName(type, filename));
    const off = `${file}.disabled`;
    if (enabled && fs.existsSync(off)) fs.renameSync(off, file);
    if (!enabled && fs.existsSync(file)) fs.renameSync(file, off);
  }

  remove(instance: Instance, type: ContentType, filename: string) {
    const file = path.join(this.dir(instance.id, type), this.safeName(type, filename));
    fs.rmSync(file, { force: true });
    fs.rmSync(`${file}.disabled`, { force: true });
    const index = this.readIndex(instance.id, type);
    delete index[filename];
    this.writeIndex(instance.id, type, index);
  }

  /** Newest compatible version, preferring full releases. Packs and shaders fall back to the newest overall. */
  /** Whether a Modrinth project has a version for this instance. */
  async compatible(instance: Instance, type: ContentType, projectId: string): Promise<boolean> {
    try {
      const base = `${API}/project/${encodeURIComponent(projectId)}/version`;
      const qs = new URLSearchParams({ game_versions: JSON.stringify([instance.mcVersion]), loaders: JSON.stringify(modLoadersFor(instance.loader)) });
      return (await mrGet<MrVersion[]>(`${base}?${qs}`)).length > 0;
    } catch {
      return false;
    }
  }

  private async bestVersion(instance: Instance, type: ContentType, projectId: string): Promise<MrVersion | null> {
    const base = `${API}/project/${encodeURIComponent(projectId)}/version`;
    const qs = new URLSearchParams({ game_versions: JSON.stringify([instance.mcVersion]) });
    if (type === "mod") qs.set("loaders", JSON.stringify(modLoadersFor(instance.loader)));
    if (type === "resourcepack") qs.set("loaders", JSON.stringify(["minecraft"]));
    let versions = await mrGet<MrVersion[]>(`${base}?${qs}`);
    // Many resource packs and shaders keep working across game versions but don't list every one.
    if (!versions.length && type !== "mod") versions = await mrGet<MrVersion[]>(base);
    return versions.find((v) => v.version_type === "release") ?? versions[0] ?? null;
  }

  /**
   * Installs a project (and, for mods, its required dependencies). Replaces an older file
   * of the same project. Returns the titles installed.
   */
  async install(instance: Instance, type: ContentType, projectId: string, log: (msg: string) => void): Promise<InstallResult> {
    const installed: string[] = [];
    const manual: ManualDownload[] = [];
    const seen = new Set<string>();
    const index = this.readIndex(instance.id, type);
    const present = new Set(this.installedProjects(instance, type));

    const installOne = async (pid: string, versionId: string | null, asDependency: boolean): Promise<void> => {
      if (seen.has(pid)) return;
      seen.add(pid);
      if (asDependency && present.has(pid)) return; // keep whatever version the user already has
      if (isCurseForgeId(pid)) return installCf(pid, asDependency);

      const version = versionId
        ? await mrGet<MrVersion>(`${API}/version/${encodeURIComponent(versionId)}`)
        : await this.bestVersion(instance, type, pid);
      if (!version) {
        const msg = `No version of ${pid} for ${instance.loader} ${instance.mcVersion}`;
        if (asDependency) { log(`Skipped dependency: ${msg}`); return; }
        throw new Error(msg);
      }
      const project = await mrGet<MrProject>(`${API}/project/${encodeURIComponent(version.project_id)}`);
      const file = version.files.find((f) => f.primary) ?? version.files[0];
      if (!file) throw new Error(`${project.title} ${version.version_number} has no downloadable file`);
      const filename = this.safeName(type, file.filename);

      // Remove an older file of the same project first.
      for (const [oldFile, entry] of Object.entries(index)) {
        if (entry.projectId === version.project_id && oldFile !== filename) {
          this.remove(instance, type, oldFile);
          delete index[oldFile];
        }
      }

      log(`Downloading ${project.title} ${version.version_number}`);
      const dest = path.join(this.dir(instance.id, type), filename);
      fs.rmSync(`${dest}.disabled`, { force: true }); // installing again re-enables it
      await downloadFile({ url: file.url, dest, sha1: file.hashes.sha1, size: file.size });
      index[filename] = {
        projectId: version.project_id,
        versionId: version.id,
        title: project.title,
        versionNumber: version.version_number,
        iconUrl: project.icon_url,
        dependency: asDependency || undefined,
      };
      this.writeIndex(instance.id, type, index);
      installed.push(project.title);

      if (type !== "mod") return; // packs and shaders have no dependencies to fetch
      for (const dep of version.dependencies) {
        if (dep.dependency_type !== "required") continue;
        if (dep.project_id) await installOne(dep.project_id, dep.version_id ?? null, true);
        else if (dep.version_id) {
          const v = await mrGet<MrVersion>(`${API}/version/${encodeURIComponent(dep.version_id)}`);
          await installOne(v.project_id, v.id, true);
        }
      }
    };

    /** CurseForge: newest fitting file, its required dependencies from CurseForge too. */
    const installCf = async (pid: string, asDependency: boolean) => {
      const modId = cfIdOf(pid);
      const [mod, file] = await Promise.all([getCfMod(modId), bestCfFile(instance, type, modId)]);
      if (!file) {
        const msg = `No file of ${mod.name} for ${instance.loader} ${instance.mcVersion}`;
        if (asDependency) { log(`Skipped dependency: ${msg}`); return; }
        throw new Error(msg);
      }
      if (!cfDownloadAllowed(mod, file)) {
        // The author disallows third-party downloads: never fetch it, send the user to the official page.
        log(`${mod.name}: its author only allows downloads on curseforge.com`);
        manual.push({ name: mod.name, url: cfPageUrl(type, mod, file.id) });
        return;
      }
      const filename = this.safeName(type, file.fileName);
      for (const [oldFile, entry] of Object.entries(index)) {
        if (entry.projectId === pid && oldFile !== filename) {
          this.remove(instance, type, oldFile);
          delete index[oldFile];
        }
      }
      log(`Downloading ${mod.name} ${file.displayName} (CurseForge)`);
      const dest = path.join(this.dir(instance.id, type), filename);
      fs.rmSync(`${dest}.disabled`, { force: true });
      await downloadFile({ url: file.downloadUrl, dest, sha1: cfSha1(file), size: file.fileLength });
      index[filename] = { projectId: pid, versionId: String(file.id), dependency: asDependency || undefined, source: "curseforge" };
      this.writeIndex(instance.id, type, index);
      installed.push(mod.name);
      if (type !== "mod") return;
      for (const dep of file.dependencies) {
        if (dep.relationType === 3) await installOne(`cf:${dep.modId}`, null, true);
      }
    };

    await installOne(projectId, null, false);
    return { installed, manual };
  }

  /** Checks Modrinth for newer compatible versions of installed items. */
  async checkUpdates(instance: Instance, type: ContentType): Promise<Record<string, string>> {
    const updates: Record<string, string> = {};
    const index = this.readIndex(instance.id, type);
    await Promise.all(
      Object.entries(index).map(async ([file, entry]) => {
        try {
          if (isCurseForgeId(entry.projectId)) {
            const best = await bestCfFile(instance, type, cfIdOf(entry.projectId));
            if (best && String(best.id) !== entry.versionId) updates[file] = best.displayName;
            return;
          }
          const best = await this.bestVersion(instance, type, entry.projectId);
          if (best && best.id !== entry.versionId) updates[file] = best.version_number;
        } catch {
          /* ignore single failures */
        }
      }),
    );
    return updates;
  }

  async update(instance: Instance, type: ContentType, filename: string, log: (msg: string) => void) {
    const entry = this.readIndex(instance.id, type)[this.safeName(type, filename)];
    if (!entry) throw new Error("This wasn't installed from Modrinth");
    const wasEnabled = this.list(instance, type).find((m) => m.filename === filename)?.enabled ?? true;
    // Installing again fetches the newest compatible version and replaces the old file.
    await this.install(instance, type, entry.projectId, log);
    const fresh = Object.entries(this.readIndex(instance.id, type)).find(([, e]) => e.projectId === entry.projectId);
    if (fresh) {
      if (entry.dependency) {
        const index = this.readIndex(instance.id, type);
        index[fresh[0]].dependency = true;
        this.writeIndex(instance.id, type, index);
      }
      if (!wasEnabled) this.setEnabled(instance, type, fresh[0], false);
    }
  }

  private async projectId(slug: string): Promise<string> {
    if (!this.slugIds.has(slug)) this.slugIds.set(slug, (await mrGet<MrProject>(`${API}/project/${slug}`)).id);
    return this.slugIds.get(slug)!;
  }

  /** Shaders need Iris (Fabric/Quilt/NeoForge) or Oculus (Forge). Says which one and whether it's installed. */
  async shaderLoader(instance: Instance): Promise<{ slug: string | null; name: string | null; installed: boolean }> {
    const slug = SHADER_LOADER[instance.loader] ?? null;
    if (!slug) return { slug: null, name: null, installed: false };
    const name = slug === "iris" ? "Iris" : "Oculus";
    const mods = this.list(instance, "mod").filter((m) => m.enabled);
    if (mods.some((m) => new RegExp(`^${slug}`, "i").test(m.filename))) return { slug, name, installed: true };
    try {
      const id = await this.projectId(slug);
      return { slug, name, installed: mods.some((m) => m.meta?.projectId === id) };
    } catch {
      return { slug, name, installed: false };
    }
  }

  /**
   * Recognises files that arrived without an index entry (e.g. from a modpack) by their hash,
   * so they show their real title, version and icon instead of "manual".
   */
  async identify(instance: Instance): Promise<number> {
    let found = 0;
    for (const type of CONTENT_TYPES) {
      const index = this.readIndex(instance.id, type);
      const unknown = this.list(instance, type).filter((i) => !i.meta);
      if (!unknown.length) continue;
      const dir = this.dir(instance.id, type);
      const byHash = new Map<string, string>();
      for (const item of unknown) {
        const file = path.join(dir, item.enabled ? item.filename : `${item.filename}.disabled`);
        byHash.set(sha1File(file), item.filename);
      }
      const versions = await mrPost<Record<string, MrVersion>>(`${API}/version_files`, { hashes: [...byHash.keys()], algorithm: "sha1" });
      const ids = [...new Set(Object.values(versions).map((v) => v.project_id))];
      if (!ids.length) continue;
      const projects = await mrGet<MrProject[]>(`${API}/projects?ids=${encodeURIComponent(JSON.stringify(ids))}`);
      const projectById = new Map(projects.map((p) => [p.id, p]));
      for (const [hash, v] of Object.entries(versions)) {
        const filename = byHash.get(hash);
        const project = projectById.get(v.project_id);
        if (!filename || !project) continue;
        index[filename] = { projectId: v.project_id, versionId: v.id, title: project.title, versionNumber: v.version_number, iconUrl: project.icon_url };
        found++;
      }
      this.writeIndex(instance.id, type, index);
    }
    return found;
  }
}

/** Everything the details page shows, fetched live (nothing is stored). */
export interface ProjectDetails {
  title: string;
  author?: string;
  summary: string;
  body: string;
  icon?: string | null;
  gallery: string[];
  downloads: number;
  categories: string[];
  pageUrl: string;
  source: "modrinth" | "curseforge";
}

/** Markdown/HTML description → plain paragraphs (no remote HTML is ever rendered). */
function plainText(md: string): string {
  return md
    .replace(/<[^>]+>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/[*_`~>]+/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*(\n\s*)+/g, "\n\n")
    .trim()
    .slice(0, 4000);
}

export async function projectDetails(projectId: string, type: ContentType): Promise<ProjectDetails> {
  if (isCurseForgeId(projectId)) {
    const mod = await getCfMod(cfIdOf(projectId));
    return {
      title: mod.name,
      author: mod.authors?.[0]?.name,
      summary: mod.summary,
      body: "",
      icon: mod.logo?.thumbnailUrl ?? null,
      gallery: (mod.screenshots ?? []).map((s) => s.thumbnailUrl || s.url).filter(Boolean).slice(0, 8),
      downloads: mod.downloadCount,
      categories: [],
      pageUrl: cfPageUrl(type, mod),
      source: "curseforge",
    };
  }
  const p = await mrGet<{
    title: string; description: string; body: string; icon_url?: string | null; slug: string; project_type: string;
    downloads: number; categories: string[]; gallery: { url: string; raw_url?: string; featured?: boolean }[]; team: string;
  }>(`${API}/project/${encodeURIComponent(projectId)}`);
  let author: string | undefined;
  try {
    const members = await mrGet<{ role: string; user: { username: string } }[]>(`${API}/team/${p.team}/members`);
    author = (members.find((m) => m.role === "Owner") ?? members[0])?.user.username;
  } catch {
    /* no author shown */
  }
  return {
    title: p.title,
    author,
    summary: p.description,
    body: plainText(p.body ?? ""),
    icon: p.icon_url,
    gallery: (p.gallery ?? []).sort((a, b) => Number(!!b.featured) - Number(!!a.featured)).map((g) => g.url).slice(0, 8),
    downloads: p.downloads,
    categories: p.categories ?? [],
    pageUrl: `https://modrinth.com/${p.project_type}/${p.slug}`,
    source: "modrinth",
  };
}
