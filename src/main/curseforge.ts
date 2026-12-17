import { Instance, LoaderType } from "./core/instances";
import { secrets } from "./secrets";

/*
 * CurseForge (Core API, https://docs.curseforge.com/rest-api/). Projects from CurseForge
 * use ids like "cf:238222" so they live next to Modrinth ones in the same index.
 * Without a key, or while CurseForge refuses search for the key, CurseForge results are
 * simply left out of the Catalog.
 *
 * CurseForge terms, as followed here:
 *  - No caching or mirroring: nothing from the API is saved by the launcher except the ids
 *    needed to know what's installed (project id, file id). Names, authors, versions and
 *    icons are fetched live each time; icons load straight from CurseForge's CDN.
 *    The only file written is the installed mod itself, in the instance's own folder.
 *  - allowModDistribution: files whose author disallows third-party downloads (flag false or
 *    no downloadUrl) are never downloaded; the official CurseForge page opens instead.
 *  - Attribution: the author's name and a link to the official project page are shown.
 *  - Requests go straight from this computer to api.curseforge.com with Node's fetch: no
 *    proxy agent is configured and no request is routed through any other server.
 *  - The API key is added at build time from a git-ignored .env file and never logged.
 */

const API = "https://api.curseforge.com/v1";
const MINECRAFT = 432;

export type CfContentType = "mod" | "resourcepack" | "shader";
const CLASS_ID: Record<CfContentType, number> = { mod: 6, resourcepack: 12, shader: 6552 };
const CLASS_SLUG: Record<CfContentType, string> = { mod: "mc-mods", resourcepack: "texture-packs", shader: "shaders" };
// CurseForge mod loader ids. Quilt instances use Fabric mods (Quilt-only mods are rare on CurseForge).
const LOADER_ID: Partial<Record<LoaderType, number>> = { forge: 1, fabric: 4, quilt: 4, neoforge: 6 };
// Our sort names → CurseForge sortField (2 popularity, 3 last updated, 6 total downloads, 11 released date)
const SORT: Record<string, number> = { relevance: 2, follows: 2, downloads: 6, updated: 3, newest: 11 };

export const isCurseForgeId = (id: string) => id.startsWith("cf:");
export const cfIdOf = (id: string) => Number(id.slice(3));

export interface CfMod {
  id: number;
  name: string;
  slug: string;
  summary: string;
  downloadCount: number;
  dateModified: string;
  logo?: { thumbnailUrl?: string } | null;
  screenshots?: { url: string; thumbnailUrl?: string }[];
  authors?: { name: string }[];
  classId?: number;
  links?: { websiteUrl?: string };
  /** false when the author doesn't allow downloads outside curseforge.com */
  allowModDistribution?: boolean | null;
}

export interface CfFile {
  id: number;
  modId: number;
  displayName: string;
  fileName: string;
  releaseType: 1 | 2 | 3; // release, beta, alpha
  fileDate: string;
  fileLength: number;
  downloadUrl: string | null; // null when the author doesn't allow third-party downloads
  hashes: { value: string; algo: 1 | 2 }[]; // 1 = sha1, 2 = md5
  gameVersions: string[];
  dependencies: { modId: number; relationType: number }[]; // 3 = required
}

export const curseforgeAvailable = () => !!secrets().curseforgeKey;

async function cf<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      "x-api-key": secrets().curseforgeKey,
      Accept: "application/json",
      "User-Agent": "LiquidLauncher (Minecraft launcher)",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw Object.assign(new Error(`CurseForge request failed: ${res.status}`), { status: res.status });
  return ((await res.json()) as { data: T }).data;
}

// Search is refused for some keys (e.g. until CurseForge enables it). Remember that for a while
// so the Catalog doesn't wait on a request that will fail; then try again by itself.
let searchBlockedUntil = 0;

export interface CfSearchHit {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  downloads: number;
  icon_url: string | null;
  date_modified: string;
  categories: string[];
  source: "curseforge";
  page_url: string; // official CurseForge project page, for attribution
}

/** One page of CurseForge results, or null when CurseForge isn't available right now. */
export async function searchCurseForge(
  instance: Instance,
  type: CfContentType,
  params: { query: string; sort: string; offset: number },
): Promise<{ hits: CfSearchHit[]; total: number } | null> {
  if (!curseforgeAvailable() || Date.now() < searchBlockedUntil) return null;
  if (type !== "resourcepack" && instance.loader === "vanilla") return null;
  if (params.offset >= 9980) return null; // CurseForge stops paging at 10,000 results
  const qs = new URLSearchParams({
    gameId: String(MINECRAFT),
    classId: String(CLASS_ID[type]),
    gameVersion: instance.mcVersion,
    sortField: String(SORT[params.sort] ?? 2),
    sortOrder: "desc",
    index: String(params.offset),
    pageSize: "20",
  });
  if (params.query) qs.set("searchFilter", params.query);
  if (type === "mod" && LOADER_ID[instance.loader]) qs.set("modLoaderType", String(LOADER_ID[instance.loader]));
  try {
    const res = await fetch(`${API}/mods/search?${qs}`, {
      headers: { "x-api-key": secrets().curseforgeKey, Accept: "application/json", "User-Agent": "LiquidLauncher (Minecraft launcher)" },
    });
    if (res.status === 403) {
      searchBlockedUntil = Date.now() + 10 * 60 * 1000;
      return null;
    }
    if (!res.ok) return null;
    const body = (await res.json()) as { data: CfMod[]; pagination: { totalCount: number } };
    return {
      total: Math.min(body.pagination.totalCount, 10000),
      hits: body.data.map((m) => ({
        project_id: `cf:${m.id}`,
        slug: m.slug,
        title: m.name,
        description: m.summary,
        author: m.authors?.[0]?.name ?? "",
        downloads: m.downloadCount,
        icon_url: m.logo?.thumbnailUrl ?? null,
        date_modified: m.dateModified,
        categories: [],
        source: "curseforge",
        page_url: cfPageUrl(type, m),
      })),
    };
  } catch {
    return null;
  }
}

export function getCfMod(id: number): Promise<CfMod> {
  return cf<CfMod>(`/mods/${id}`);
}

/** Several projects in one request (live details for the installed list). */
export function getCfMods(ids: number[]): Promise<CfMod[]> {
  return ids.length ? cf<CfMod[]>("/mods", { modIds: ids }) : Promise.resolve([]);
}

/** Several files in one request (live version names for the installed list). */
export function getCfFiles(ids: number[]): Promise<CfFile[]> {
  return ids.length ? cf<CfFile[]>("/mods/files", { fileIds: ids }) : Promise.resolve([]);
}

/** True when CurseForge allows the launcher to download this file itself. */
export function cfDownloadAllowed(mod: CfMod, file: CfFile): file is CfFile & { downloadUrl: string } {
  return mod.allowModDistribution !== false && !!file.downloadUrl;
}

/** Newest fitting file for this instance, preferring full releases. Packs and shaders fall back to any version. */
export async function bestCfFile(instance: Instance, type: CfContentType, modId: number): Promise<CfFile | null> {
  const qs = new URLSearchParams({ gameVersion: instance.mcVersion, pageSize: "50" });
  if (type === "mod" && LOADER_ID[instance.loader]) qs.set("modLoaderType", String(LOADER_ID[instance.loader]));
  let files = await cf<CfFile[]>(`/mods/${modId}/files?${qs}`);
  if (!files.length && type !== "mod") files = await cf<CfFile[]>(`/mods/${modId}/files?pageSize=50`);
  files.sort((a, b) => b.fileDate.localeCompare(a.fileDate));
  return files.find((f) => f.releaseType === 1) ?? files[0] ?? null;
}

export function cfSha1(file: CfFile): string | undefined {
  return file.hashes.find((h) => h.algo === 1)?.value;
}

export function cfPageUrl(type: CfContentType, mod: CfMod, fileId?: number): string {
  const base = mod.links?.websiteUrl || `https://www.curseforge.com/minecraft/${CLASS_SLUG[type]}/${mod.slug}`;
  return fileId ? `${base}/download/${fileId}` : base;
}

// ---------- Maps (CurseForge class "Worlds") ----------
const MAPS_CLASS = 17;
export interface CfMapHit { id: number; name: string; summary: string; author: string; icon: string | null; downloads: number; pageUrl: string }

function mapHit(m: CfMod): CfMapHit {
  const url = m.links?.websiteUrl || `https://www.curseforge.com/minecraft/worlds/${m.slug}`;
  return { id: m.id, name: m.name, summary: m.summary, author: m.authors?.[0]?.name ?? "", icon: m.logo?.thumbnailUrl ?? null, downloads: m.downloadCount, pageUrl: url };
}

/** Map search. While CurseForge refuses search for this key, falls back to its featured maps. */
export async function searchCfMaps(query: string): Promise<{ hits: CfMapHit[]; limited: boolean }> {
  if (!curseforgeAvailable()) return { hits: [], limited: true };
  if (Date.now() >= searchBlockedUntil) {
    try {
      const qs = new URLSearchParams({ gameId: String(MINECRAFT), classId: String(MAPS_CLASS), searchFilter: query, sortField: "2", sortOrder: "desc", pageSize: "30" });
      const list = await cf<CfMod[]>(`/mods/search?${qs}`);
      return { hits: list.map(mapHit), limited: false };
    } catch (err) {
      if ((err as { status?: number }).status === 403) searchBlockedUntil = Date.now() + 10 * 60 * 1000;
      else throw err;
    }
  }
  const f = await cf<{ featured: CfMod[]; popular: CfMod[]; recentlyUpdated: CfMod[] }>("/mods/featured", { gameId: MINECRAFT, excludedModIds: [], gameVersionTypeId: null });
  const seen = new Set<number>();
  const maps = [...f.featured, ...f.popular, ...f.recentlyUpdated].filter((m) => m.classId === MAPS_CLASS && !seen.has(m.id) && seen.add(m.id));
  const q = query.trim().toLowerCase();
  return { hits: maps.filter((m) => !q || m.name.toLowerCase().includes(q)).map(mapHit), limited: true };
}

export async function cfMapFiles(modId: number): Promise<CfFile[]> {
  const files = await cf<CfFile[]>(`/mods/${modId}/files?pageSize=20`);
  return files.sort((a, b) => b.fileDate.localeCompare(a.fileDate));
}
