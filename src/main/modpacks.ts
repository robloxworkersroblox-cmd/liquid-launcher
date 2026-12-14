import fs from "fs";
import path from "path";
import AdmZip from "adm-zip";
import { Paths } from "./core/paths";
import { downloadAll, downloadFile, DownloadTask } from "./core/http";
import { Instance, LoaderType, Store } from "./core/instances";
import { API, ContentManager, mrGet, MrVersion, SearchHit, SearchParams, searchQuery } from "./modrinth";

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
