import fs from "fs";
import path from "path";
import AdmZip from "adm-zip";
import { Paths } from "./paths";
import { DownloadTask, downloadAll, downloadFile } from "./http";
import { osName, rulesAllow } from "./rules";
import { mavenPath, ResolvedVersion } from "./versions";

export type ProgressFn = (stage: string, done: number, total: number) => void;

const ASSET_BASE = "https://resources.download.minecraft.net";
const MOJANG_LIBRARIES = "https://libraries.minecraft.net/";

export interface LibraryPlan {
  classpath: string[];
  natives: string[];
  downloads: DownloadTask[];
}

function currentArchDir(): string {
  return process.arch === "arm64" ? "arm64" : process.arch === "ia32" ? "x86" : "x64";
}

/** Works out which library files this version needs, where they go and where to fetch them. */
export function planLibraries(paths: Paths, version: ResolvedVersion): LibraryPlan {
  const classpath: string[] = [];
  const natives: string[] = [];
  const downloads: DownloadTask[] = [];
  const archBits = process.arch === "ia32" ? "32" : "64";

  for (const lib of version.libraries) {
    if (!rulesAllow(lib.rules)) continue;

    // Old-style natives (pre-1.19): a classifier jar that is extracted, not put on the classpath.
    const nativeKey = lib.natives?.[osName()]?.replace("${arch}", archBits);
    if (nativeKey) {
      const art = lib.downloads?.classifiers?.[nativeKey];
      const rel = art?.path ?? mavenPath(`${lib.name}:${nativeKey}`);
      const dest = path.join(paths.libraries, rel);
      downloads.push({ url: art?.url ?? (lib.url ?? MOJANG_LIBRARIES) + rel, dest, sha1: art?.sha1, size: art?.size });
      natives.push(dest);
    }

    const art = lib.downloads?.artifact;
    if (art || !lib.downloads) {
      const rel = art?.path ?? mavenPath(lib.name);
      const dest = path.join(paths.libraries, rel);
      let url = art?.url;
      if (url === undefined) {
        const base = lib.url ?? MOJANG_LIBRARIES;
        url = (base.endsWith("/") ? base : `${base}/`) + rel;
      }
      // Forge marks installer-generated files with an empty url: they must already exist locally.
      if (url) downloads.push({ url, dest, sha1: art?.sha1 ?? lib.sha1, size: art?.size ?? lib.size });
      classpath.push(dest);
      // New-style natives (1.19+): "group:artifact:version:natives-<os>" jars on the classpath.
      if (lib.name.includes(":natives-")) natives.push(dest);
    }
  }
  return { classpath: [...new Set(classpath)], natives: [...new Set(natives)], downloads };
}

/** Pulls native libraries (.dll/.so/.dylib) out of their jars into a flat directory. */
function extractNatives(jars: string[], outDir: string) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const archDirs = ["x64", "arm64", "x86"];
  const mine = currentArchDir();
  for (const jar of jars) {
    if (!fs.existsSync(jar)) continue;
    // Skip jars built for another CPU (e.g. natives-windows-arm64 on x64).
    const base = path.basename(jar, ".jar");
    if (archDirs.some((a) => a !== mine && base.endsWith(`-${a}`))) continue;
    if (mine !== "x64" && !base.endsWith(`-${mine}`) && jars.some((j) => path.basename(j, ".jar") === `${base}-${mine}`)) continue;

    for (const entry of new AdmZip(jar).getEntries()) {
      if (entry.isDirectory || entry.entryName.startsWith("META-INF/")) continue;
      if (!/\.(dll|so|dylib|jnilib)$/.test(entry.entryName)) continue;
      const parts = entry.entryName.split("/");
      if (parts.some((p) => archDirs.includes(p) && p !== mine)) continue;
      fs.writeFileSync(path.join(outDir, parts[parts.length - 1]), entry.getData());
    }
  }
}

interface AssetIndex {
  objects: Record<string, { hash: string; size: number }>;
  virtual?: boolean;
  map_to_resources?: boolean;
}

/** Downloads the asset index and objects. Returns the directory passed as ${game_assets}. */
async function installAssets(paths: Paths, version: ResolvedVersion, gameDir: string, progress: ProgressFn): Promise<string> {
  const idx = version.assetIndex;
  if (!idx) return paths.assets;
  const indexFile = path.join(paths.assets, "indexes", `${idx.id}.json`);
  await downloadFile({ url: idx.url, dest: indexFile, sha1: idx.sha1, size: idx.size });
  const index = JSON.parse(fs.readFileSync(indexFile, "utf8")) as AssetIndex;

  const objects = Object.entries(index.objects);
  const tasks: DownloadTask[] = objects.map(([, o]) => ({
    url: `${ASSET_BASE}/${o.hash.slice(0, 2)}/${o.hash}`,
    dest: path.join(paths.assets, "objects", o.hash.slice(0, 2), o.hash),
    size: o.size, // size-only check keeps re-launches fast; files are content-addressed anyway
  }));
  await downloadAll(tasks, (d, t) => progress("Downloading assets", d, t), 24);

  // Very old versions read assets by name from a "virtual" or "resources" folder.
  const legacyDir = index.map_to_resources
    ? path.join(gameDir, "resources")
    : index.virtual
      ? path.join(paths.assets, "virtual", idx.id)
      : null;
  if (legacyDir) {
    for (const [name, o] of objects) {
      const dest = path.join(legacyDir, name);
      if (fs.existsSync(dest)) continue;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(path.join(paths.assets, "objects", o.hash.slice(0, 2), o.hash), dest);
    }
    return legacyDir;
  }
  return paths.assets;
}

export interface InstallResult {
  libraries: LibraryPlan;
  clientJar: string;
  nativesDir: string;
  gameAssets: string;
  loggingArg?: string;
}

/** Makes sure everything needed to run `version` is on disk. Safe to call before every launch. */
export async function installVersion(
  paths: Paths,
  version: ResolvedVersion,
  gameDir: string,
  progress: ProgressFn,
): Promise<InstallResult> {
  const clientJar = paths.versionJar(version.jarId);
  const client = version.downloads?.client;
  if (client) {
    progress("Downloading game", 0, 1);
    await downloadFile({ url: client.url, dest: clientJar, sha1: client.sha1, size: client.size });
    progress("Downloading game", 1, 1);
  } else if (!fs.existsSync(clientJar)) {
    throw new Error(`No client jar for ${version.jarId}`);
  }

  const libraries = planLibraries(paths, version);
  await downloadAll(libraries.downloads, (d, t) => progress("Downloading libraries", d, t));
  for (const file of libraries.classpath) {
    if (!fs.existsSync(file)) throw new Error(`Missing library: ${file}`);
  }

  const nativesDir = paths.nativesDir(version.id);
  progress("Extracting natives", 0, 1);
  extractNatives(libraries.natives, nativesDir);
  progress("Extracting natives", 1, 1);

  const gameAssets = await installAssets(paths, version, gameDir, progress);

  let loggingArg: string | undefined;
  const logging = version.logging?.client;
  if (logging) {
    const file = path.join(paths.assets, "log_configs", logging.file.id);
    await downloadFile({ url: logging.file.url, dest: file, sha1: logging.file.sha1, size: logging.file.size });
    loggingArg = logging.argument.replace("${path}", file);
  }

  return { libraries, clientJar, nativesDir, gameAssets, loggingArg };
}
