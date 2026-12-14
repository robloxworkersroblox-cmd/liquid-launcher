import fs from "fs";
import path from "path";
import { Paths } from "./paths";
import { downloadFile, fetchJson } from "./http";
import { Rule } from "./rules";

const MANIFEST_URL = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

export interface ManifestEntry {
  id: string;
  type: "release" | "snapshot" | "old_beta" | "old_alpha";
  url: string;
  sha1: string;
  releaseTime: string;
}

export interface Manifest {
  latest: { release: string; snapshot: string };
  versions: ManifestEntry[];
}

export interface Artifact { path?: string; url: string; sha1?: string; size?: number }

export interface Library {
  name: string;
  url?: string; // Maven repo base (Fabric/Quilt style libraries)
  downloads?: { artifact?: Artifact; classifiers?: Record<string, Artifact> };
  natives?: Record<string, string>;
  extract?: { exclude?: string[] };
  rules?: Rule[];
  sha1?: string;
  size?: number;
}

export type Argument = string | { rules?: Rule[]; value: string | string[] };

export interface VersionJson {
  id: string;
  type?: string;
  inheritsFrom?: string;
  mainClass: string;
  minecraftArguments?: string;
  arguments?: { game?: Argument[]; jvm?: Argument[] };
  libraries: Library[];
  assetIndex?: { id: string; url: string; sha1: string; size: number; totalSize?: number };
  assets?: string;
  downloads?: { client?: Artifact };
  javaVersion?: { component: string; majorVersion: number };
  logging?: { client?: { argument: string; file: { id: string; url: string; sha1: string; size: number } } };
}

/** A version with its inheritance chain merged, plus the id whose jar is the game client. */
export interface ResolvedVersion extends VersionJson {
  jarId: string;
}

let manifestCache: Manifest | null = null;

export async function getManifest(paths: Paths, refresh = false): Promise<Manifest> {
  const cacheFile = path.join(paths.cache, "version_manifest_v2.json");
  if (manifestCache && !refresh) return manifestCache;
  try {
    manifestCache = await fetchJson<Manifest>(MANIFEST_URL);
    fs.writeFileSync(cacheFile, JSON.stringify(manifestCache));
  } catch (err) {
    // Offline: fall back to the last manifest we saw.
    if (!fs.existsSync(cacheFile)) throw err;
    manifestCache = JSON.parse(fs.readFileSync(cacheFile, "utf8")) as Manifest;
  }
  return manifestCache;
}

/** Loads a version JSON from disk, downloading vanilla ones from Mojang if missing. */
export async function loadVersionJson(paths: Paths, id: string): Promise<VersionJson> {
  const file = paths.versionJson(id);
  if (!fs.existsSync(file)) {
    const manifest = await getManifest(paths);
    const entry = manifest.versions.find((v) => v.id === id);
    if (!entry) throw new Error(`Unknown version "${id}" (not installed and not in Mojang's manifest)`);
    await downloadFile({ url: entry.url, dest: file, sha1: entry.sha1 });
  }
  return JSON.parse(fs.readFileSync(file, "utf8")) as VersionJson;
}

function libraryKey(name: string): string {
  const [group, artifact, , classifier] = name.split("@")[0].split(":");
  return classifier ? `${group}:${artifact}:${classifier}` : `${group}:${artifact}`;
}

function merge(child: VersionJson, parent: ResolvedVersion): ResolvedVersion {
  const childKeys = new Set(child.libraries.map((l) => libraryKey(l.name)));
  return {
    ...parent,
    ...child,
    jarId: parent.jarId,
    inheritsFrom: undefined,
    libraries: [...child.libraries, ...parent.libraries.filter((l) => !childKeys.has(libraryKey(l.name)))],
    arguments: {
      game: [...(parent.arguments?.game ?? []), ...(child.arguments?.game ?? [])],
      jvm: [...(parent.arguments?.jvm ?? []), ...(child.arguments?.jvm ?? [])],
    },
    minecraftArguments: child.minecraftArguments ?? parent.minecraftArguments,
    assetIndex: child.assetIndex ?? parent.assetIndex,
    assets: child.assets ?? parent.assets,
    downloads: child.downloads ?? parent.downloads,
    javaVersion: child.javaVersion ?? parent.javaVersion,
    logging: child.logging ?? parent.logging,
  };
}

export async function resolveVersion(paths: Paths, id: string): Promise<ResolvedVersion> {
  const json = await loadVersionJson(paths, id);
  if (!json.inheritsFrom) {
    return { ...json, jarId: json.id };
  }
  const parent = await resolveVersion(paths, json.inheritsFrom);
  const merged = merge(json, parent);
  // Pre-1.13 loader profiles only have minecraftArguments; don't mix in an empty "arguments".
  if (!json.arguments && !parent.arguments) delete merged.arguments;
  return merged;
}

/** "group:artifact:version[:classifier][@ext]" -> "group/path/artifact/version/artifact-version[-classifier].ext" */
export function mavenPath(name: string): string {
  const [coords, ext = "jar"] = name.split("@");
  const [group, artifact, version, classifier] = coords.split(":");
  const file = `${artifact}-${version}${classifier ? `-${classifier}` : ""}.${ext}`;
  return [...group.split("."), artifact, version, file].join("/");
}
