import fs from "fs";
import path from "path";
import AdmZip from "adm-zip";
import { Paths } from "./core/paths";
import { downloadAll, downloadFile, DownloadTask } from "./core/http";
import { Instance, LoaderType, Store } from "./core/instances";
import { API, ContentManager, ContentType, HEADERS, mrGet, MrVersion, SearchHit, SearchParams, searchQuery } from "./modrinth";
import { cfDownloadAllowed, cfPageUrl, cfSha1, curseforgeAvailable, getCfFiles, getCfMods } from "./curseforge";

/*
 * CurseForge modpacks (.zip): manifest.json (game version, loader, a list of project/file ids)
 * plus an "overrides" folder. Files are fetched live from the CurseForge API; files whose
 * authors don't allow other launchers to download them are listed for the user to get by hand
 * from the official page (never downloaded another way).
 */
interface CfManifest {
  manifestType?: string;
  name?: string;
  version?: string;
  minecraft: { version: string; modLoaders?: { id: string; primary?: boolean }[] };
  files: { projectID: number; fileID: number; required?: boolean }[];
  overrides?: string;
}

// CurseForge class ids → where the file goes.
const CF_CLASS_TYPE: Record<number, ContentType> = { 6: "mod", 12: "resourcepack", 6552: "shader" };
const TYPE_DIR: Record<ContentType, string> = { mod: "mods", resourcepack: "resourcepacks", shader: "shaderpacks" };

/** A CurseForge file the user has to download from curseforge.com themselves. */
export interface ManualFile {
  name: string;
  url: string;
  fileName: string;
  sha1?: string;
  size: number;
  type: ContentType;
  modId: number;
  fileId: number;
}

export interface PackResult {
  instance: Instance;
  /** CurseForge files the author only allows from curseforge.com (and that aren't on Modrinth). */
  manual: ManualFile[];
}

const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");

/*
 * Modrinth modpacks (.mrpack): a zip holding modrinth.index.json (game version, loader,
 * and a list of files to download) plus "overrides" folders copied into the game folder.
 * Spec: https://support.modrinth.com/en/articles/8802351-modrinth-modpack-format-mrpack
 */

interface PackIndex {
  formatVersion: number;
  game: string;
  versionId: string;
  name: string;
  summary?: string;
  files: {
    path: string;
    hashes: { sha1: string; sha512?: string };
    env?: { client?: "required" | "optional" | "unsupported"; server?: string };
    downloads: string[];
    fileSize?: number;
  }[];
  dependencies: Record<string, string>;
}

export interface PackMeta {
  projectId?: string;
  versionId?: string;
  title?: string;
  iconUrl?: string | null;
}

type Progress = (stage: string, done: number, total: number) => void;

// The format only allows downloads from these hosts; anything else is refused.
const ALLOWED_HOSTS = ["cdn.modrinth.com", "github.com", "raw.githubusercontent.com", "gitlab.com"];

export async function searchModpacks(params: SearchParams) {
  const qs = searchQuery([["project_type:modpack"]], params);
  return mrGet<{ hits: SearchHit[]; total_hits: number }>(`${API}/search?${qs}`);
}

/** Keeps a path from a pack inside the game folder (no "..", no absolute paths). */
function safeJoin(root: string, rel: string): string {
  const target = path.resolve(root, rel);
  if (target !== root && !target.startsWith(root + path.sep)) throw new Error(`Modpack contains an unsafe path: ${rel}`);
  return target;
}

function loaderFrom(deps: Record<string, string>): { loader: LoaderType; loaderVersion?: string } {
  const mc = deps.minecraft;
  if (deps["fabric-loader"]) return { loader: "fabric", loaderVersion: deps["fabric-loader"] };
  if (deps["quilt-loader"]) return { loader: "quilt", loaderVersion: deps["quilt-loader"] };
  if (deps.neoforge) return { loader: "neoforge", loaderVersion: deps.neoforge };
  // Forge versions in our list are "<mc>-<forge>", the pack stores just "<forge>".
  if (deps.forge) return { loader: "forge", loaderVersion: deps.forge.startsWith(`${mc}-`) ? deps.forge : `${mc}-${deps.forge}` };
  return { loader: "vanilla" };
}

export class ModpackInstaller {
  constructor(private paths: Paths, private store: Store, private content: ContentManager) {}

  /** Downloads the newest release of a Modrinth modpack and installs it as a new instance. */
  async installFromProject(projectId: string, progress: Progress): Promise<Instance> {
    progress("Finding modpack version", 0, 1);
    const versions = await mrGet<MrVersion[]>(`${API}/project/${encodeURIComponent(projectId)}/version`);
    const version = versions.find((v) => v.version_type === "release") ?? versions[0];
    if (!version) throw new Error("This modpack has no versions to install");
    const file = version.files.find((f) => f.primary && f.filename.endsWith(".mrpack")) ?? version.files.find((f) => f.filename.endsWith(".mrpack"));
    if (!file) throw new Error("This modpack version has no .mrpack file");
    const project = await mrGet<{ title: string; icon_url?: string | null }>(`${API}/project/${encodeURIComponent(projectId)}`);

    progress("Downloading modpack", 0, 1);
    const dest = path.join(this.paths.cache, "modpacks", path.basename(file.filename));
    await downloadFile({ url: file.url, dest, sha1: file.hashes.sha1, size: file.size });
    progress("Downloading modpack", 1, 1);
    return this.installFromFile(dest, { projectId, versionId: version.id, title: project.title, iconUrl: project.icon_url }, progress);
  }

  /** Installs a CurseForge modpack .zip from disk as a new instance. */
  async installCurseForgeFile(file: string, progress: Progress): Promise<PackResult> {
    if (!curseforgeAvailable()) throw new Error("CurseForge modpacks need the CurseForge connection, which isn't set up in this build");
    const zip = new AdmZip(file);
    const raw = zip.readAsText("manifest.json");
    if (!raw) throw new Error("This isn't a CurseForge modpack (no manifest.json)");
    const manifest = JSON.parse(raw.replace(/^\uFEFF/, "")) as CfManifest;
    const mc = manifest.minecraft?.version;
    if (!mc || !Array.isArray(manifest.files)) throw new Error("This modpack's manifest.json is incomplete");

    const primary = manifest.minecraft.modLoaders?.find((l) => l.primary) ?? manifest.minecraft.modLoaders?.[0];
    const [kind, ...rest] = (primary?.id ?? "").split("-");
    const ver = rest.join("-");
    let loader: LoaderType = "vanilla";
    let loaderVersion: string | undefined;
    if (kind === "forge") (loader = "forge"), (loaderVersion = ver.startsWith(`${mc}-`) ? ver : `${mc}-${ver}`);
    else if (kind === "neoforge") (loader = "neoforge"), (loaderVersion = ver);
    else if (kind === "fabric") (loader = "fabric"), (loaderVersion = ver);
    else if (kind === "quilt") (loader = "quilt"), (loaderVersion = ver);

    const name = manifest.name || path.basename(file, path.extname(file));
    let instance = this.store.create({ name: name.slice(0, 48), mcVersion: mc, loader, loaderVersion });
    const gameDir = this.paths.instanceGameDir(instance.id);
    const manual: ManualFile[] = [];
    try {
      progress("Reading modpack", 0, 1);
      const wanted = manifest.files.filter((f) => f.required !== false);
      const [files, mods] = await Promise.all([
        getCfFiles(wanted.map((f) => f.fileID)),
        getCfMods([...new Set(wanted.map((f) => f.projectID))]),
      ]);
      const modById = new Map(mods.map((m) => [m.id, m]));
      const tasks: DownloadTask[] = [];
      const record: { type: ContentType; filename: string; modId: number; fileId: number }[] = [];
      for (const f of files) {
        const mod = modById.get(f.modId);
        if (!mod) continue;
        const type = CF_CLASS_TYPE[mod.classId ?? 6];
        if (!type) continue; // worlds, addons… nothing to put in a game folder
        if (!cfDownloadAllowed(mod, f)) {
          manual.push({ name: mod.name, url: cfPageUrl(type, mod, f.id), fileName: path.basename(f.fileName), sha1: cfSha1(f), size: f.fileLength, type, modId: mod.id, fileId: f.id });
          continue;
        }
        const filename = path.basename(f.fileName);
        tasks.push({ url: f.downloadUrl, dest: safeJoin(gameDir, `${TYPE_DIR[type]}/${filename}`), sha1: cfSha1(f), size: f.fileLength });
        record.push({ type, filename, modId: mod.id, fileId: f.id });
      }
      await downloadAll(tasks, (d, t) => progress("Downloading modpack files", d, t), 8);

      // Files CurseForge won't let us download: many are on Modrinth too, so get them there.
      if (manual.length) {
        progress("Finding the rest on Modrinth", 0, manual.length);
        const left = await this.fromModrinth(instance, gameDir, manual, progress);
        manual.splice(0, manual.length, ...left);
      }

      const prefix = `${(manifest.overrides || "overrides").replace(/\/+$/, "")}/`;
      const entries = zip.getEntries().filter((e) => e.entryName.startsWith(prefix) && !e.isDirectory);
      entries.forEach((e, i) => {
        const dest = safeJoin(gameDir, e.entryName.slice(prefix.length));
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, e.getData());
        progress("Copying modpack settings", i + 1, entries.length);
      });

      progress("Finishing up", 0, 1);
      await this.content.identify(instance).catch(() => 0); // names for files that came from Modrinth
      for (const r of record) {
        try {
          this.content.recordCurseForge(instance, r.type, r.filename, r.modId, r.fileId);
        } catch {
          /* odd file name: still installed, just shown by file name */
        }
      }
      instance = this.store.update(instance.id, { modpack: { name: manifest.name || name, iconUrl: null } });
      progress("Finishing up", 1, 1);
      return { instance, manual };
    } catch (err) {
      this.store.delete(instance.id);
      throw err;
    }
  }

  /**
   * Gets blocked CurseForge files from Modrinth instead: first the exact same file (by hash),
   * then, for mods, the same project's version for this instance. Returns what's still missing.
   */
  private async fromModrinth(instance: Instance, gameDir: string, files: ManualFile[], progress: Progress): Promise<ManualFile[]> {
    const left: ManualFile[] = [];
    let exact: Record<string, MrVersion> = {};
    try {
      const hashes = files.map((f) => f.sha1).filter(Boolean);
      const res = await fetch(`${API}/version_files`, {
        method: "POST",
        headers: { ...HEADERS, "Content-Type": "application/json" },
        body: JSON.stringify({ hashes, algorithm: "sha1" }),
      });
      if (res.ok) exact = (await res.json()) as Record<string, MrVersion>;
    } catch {
      /* Modrinth unreachable: try by name below */
    }
    const tasks: DownloadTask[] = [];
    let done = 0;
    for (const f of files) {
      const v = f.sha1 ? exact[f.sha1] : undefined;
      const file = v?.files.find((x) => x.hashes.sha1 === f.sha1);
      if (file) {
        tasks.push({ url: file.url, dest: safeJoin(gameDir, `${TYPE_DIR[f.type]}/${path.basename(file.filename)}`), sha1: file.hashes.sha1, size: file.size });
        continue;
      }
      // Same mod by name: Modrinth slugs usually match CurseForge ones.
      let got = false;
      if (f.type === "mod") {
        try {
          const slug = new URL(f.url).pathname.split("/")[3];
          const p = slug ? await mrGet<{ id: string; title: string; project_type: string }>(`${API}/project/${encodeURIComponent(slug)}`) : null;
          if (p && p.project_type === "mod" && norm(p.title) === norm(f.name) && (await this.content.compatible(instance, "mod", p.id))) {
            got = (await this.content.install(instance, "mod", p.id, () => {})).installed.length > 0;
          }
        } catch {
          /* not on Modrinth */
        }
      }
      if (!got) left.push(f);
      progress("Finding the rest on Modrinth", ++done, files.length);
    }
    if (tasks.length) await downloadAll(tasks, (d, t) => progress("Downloading from Modrinth", d, t), 8);
    return left;
  }

  /** Installs a .mrpack file from disk as a new instance. */
  async installFromFile(file: string, meta: PackMeta, progress: Progress): Promise<Instance> {
    const zip = new AdmZip(file);
    const raw = zip.readAsText("modrinth.index.json");
    if (!raw) throw new Error("This isn't a Modrinth modpack (no modrinth.index.json)");
    const index = JSON.parse(raw) as PackIndex;
    if (index.game !== "minecraft") throw new Error(`Unsupported modpack game: ${index.game}`);
    const mc = index.dependencies.minecraft;
    if (!mc) throw new Error("The modpack doesn't say which Minecraft version it needs");

    const { loader, loaderVersion } = loaderFrom(index.dependencies);
    let instance = this.store.create({
      name: (meta.title ?? index.name ?? "Modpack").slice(0, 48),
      mcVersion: mc,
      loader,
      loaderVersion,
    });
    const gameDir = this.paths.instanceGameDir(instance.id);

    try {
      // 1. Files the pack downloads (mods, resource packs, shaders…), client side only.
      const tasks: DownloadTask[] = [];
      for (const f of index.files) {
        if (f.env?.client === "unsupported") continue;
        const url = f.downloads.find((u) => {
          try {
            return ALLOWED_HOSTS.includes(new URL(u).hostname);
          } catch {
            return false;
          }
        });
        if (!url) throw new Error(`Modpack file ${f.path} has no download from an allowed host`);
        tasks.push({ url, dest: safeJoin(gameDir, f.path), sha1: f.hashes.sha1, size: f.fileSize });
      }
      await downloadAll(tasks, (d, t) => progress("Downloading modpack files", d, t), 12);

      // 2. Overrides: configs, scripts, options… "client-overrides" win over "overrides".
      const entries = zip.getEntries();
      for (const prefix of ["overrides/", "client-overrides/"]) {
        const files = entries.filter((e) => e.entryName.startsWith(prefix) && !e.isDirectory);
        files.forEach((e, i) => {
          const dest = safeJoin(gameDir, e.entryName.slice(prefix.length));
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, e.getData());
          progress("Copying modpack settings", i + 1, files.length);
        });
      }

      // 3. Name the downloaded files properly in the content lists.
      progress("Finishing up", 0, 1);
      await this.content.identify(instance).catch(() => 0);
      instance = this.store.update(instance.id, {
        modpack: { projectId: meta.projectId, versionId: meta.versionId ?? index.versionId, name: index.name, iconUrl: meta.iconUrl ?? null },
      });
      progress("Finishing up", 1, 1);
      return instance;
    } catch (err) {
      // Don't leave a half-installed instance behind.
      this.store.delete(instance.id);
      throw err;
    }
  }
}
