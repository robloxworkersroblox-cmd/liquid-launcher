import fs from "fs";
import path from "path";
import AdmZip from "adm-zip";
import { LoaderType } from "./core/instances";

/**
 * Reads what's inside a mod jar / pack zip without the internet: which loader a mod is for,
 * which Minecraft versions it says it supports, and which other mods it needs.
 * Used when a file is opened with the launcher, and by the pre-launch check.
 */

export type FileKind = "mod" | "resourcepack" | "shader" | "modpack" | "cfmodpack" | "unknown";

type ModLoader = Exclude<LoaderType, "vanilla">;

/** What one loader sees in a jar. Multi-loader jars carry a separate one per loader. */
export interface Variant {
  /** Mod ids provided (own, "provides", and bundled jars). */
  ids: string[];
  /** Minecraft version requirement, as written by the mod ("~1.21", "[1.20.1,1.21)"). */
  mc?: string;
  mcStyle?: "fabric" | "maven" | "plain";
  /** Required mods (by id). */
  deps: string[];
}

export interface ModMeta {
  name?: string;
  version?: string;
  /** Loaders the jar has metadata for. */
  loaders: ModLoader[];
  variants: Partial<Record<ModLoader, Variant>>;
  /** All ids from every variant, and the first variant's requirement (for display). */
  ids: string[];
  mc?: string;
  mcStyle?: Variant["mcStyle"];
}

export interface FileInfo {
  path: string;
  name: string;
  kind: FileKind;
  /** Mods only. */
  mod?: ModMeta;
}

export const OPENABLE_EXTS = [".jar", ".zip", ".mrpack"];

// Ids every loader provides itself, so they're never "missing".
const BUILT_IN = new Set([
  "minecraft", "java", "fabricloader", "fabric-loader", "quilt_loader", "quilt_base", "forge", "neoforge", "javafml", "lowcodefml",
  "mcp", "fml", "forgemodloader",
]);

/** What kind of file this is, read from its contents (the extension alone isn't enough: packs and shaders are both .zip). */
export function inspectFile(file: string): FileInfo {
  const name = path.basename(file);
  const lower = name.toLowerCase();
  const info: FileInfo = { path: file, name, kind: "unknown" };
  if (!OPENABLE_EXTS.some((e) => lower.endsWith(e)) || !fs.statSync(file).isFile()) return info;
  let zip: AdmZip;
  try {
    zip = new AdmZip(file);
  } catch {
    return info; // not a zip at all
  }
  const names = zip.getEntries().map((e) => e.entryName.replace(/\\/g, "/"));
  const has = (n: string) => names.includes(n);

  if (has("modrinth.index.json")) return { ...info, kind: "modpack" };
  if (has("manifest.json") && names.some((n) => n.startsWith("overrides/")) && !lower.endsWith(".jar")) return { ...info, kind: "cfmodpack" };
  if (lower.endsWith(".jar")) {
    const mod = readModMeta(zip);
    if (mod) return { ...info, kind: "mod", mod };
  }
  if (lower.endsWith(".zip")) {
    // A pack.mcmeta at the root (or inside one top folder, as some downloads are zipped twice) means a resource pack.
    if (has("pack.mcmeta")) return { ...info, kind: "resourcepack" };
    if (names.some((n) => /^shaders\//.test(n))) return { ...info, kind: "shader" };
    if (names.some((n) => /^[^/]+\/shaders\//.test(n))) return { ...info, kind: "shader" };
    if (names.some((n) => /^[^/]+\/pack\.mcmeta$/.test(n))) return { ...info, kind: "resourcepack" };
  }
  return info;
}

/** Reads a mod's metadata from its jar. Null when the jar has none we understand. */
export function readModMeta(zip: AdmZip, depth = 0): ModMeta | null {
  const text = (n: string) => {
    const e = zip.getEntry(n);
    return e ? e.getData().toString("utf8").replace(/^\uFEFF/, "") : null;
  };
  const variants: Partial<Record<ModLoader, Variant>> = {};
  let name: string | undefined;
  let version: string | undefined;
  const nestedFabric: string[] = [];

  // Fabric (Quilt also loads these)
  const fabric = text("fabric.mod.json");
  if (fabric) {
    try {
      const j = JSON.parse(stripJsonComments(fabric));
      const v: Variant = { ids: [], deps: [] };
      if (j.id) v.ids.push(String(j.id));
      name ??= j.name;
      version ??= j.version;
      for (const p of j.provides ?? []) v.ids.push(String(p));
      for (const [id, range] of Object.entries(j.depends ?? {})) {
        if (id === "minecraft") {
          v.mc = Array.isArray(range) ? range.join(" || ") : String(range);
          v.mcStyle = "fabric";
        } else v.deps.push(id);
      }
      for (const jar of j.jars ?? []) nestedFabric.push(String(jar.file ?? ""));
      variants.fabric = v;
    } catch {
      /* broken json: ignore this part */
    }
  }

  // Quilt
  const quilt = text("quilt.mod.json");
  if (quilt) {
    try {
      const q = JSON.parse(quilt).quilt_loader ?? {};
      const v: Variant = { ids: [], deps: [] };
      if (q.id) v.ids.push(String(q.id));
      name ??= q.metadata?.name;
      version ??= q.version;
      for (const p of q.provides ?? []) v.ids.push(String(typeof p === "string" ? p : p.id));
      for (const d of q.depends ?? []) {
        const id = typeof d === "string" ? d : d.id;
        if (!id || (typeof d === "object" && d.optional)) continue;
        if (id === "minecraft") {
          const r = typeof d === "object" ? d.versions : undefined;
          if (r) {
            v.mc = Array.isArray(r) ? r.join(" || ") : typeof r === "string" ? r : undefined;
            v.mcStyle = "fabric";
          }
        } else v.deps.push(String(id));
      }
      for (const jar of q.jars ?? []) nestedFabric.push(String(jar));
      variants.quilt = v;
    } catch {
      /* ignore */
    }
  }

  // NeoForge / Forge (1.13+), each from its own file.
  for (const [file, loader] of [["META-INF/neoforge.mods.toml", "neoforge"], ["META-INF/mods.toml", "forge"]] as const) {
    const toml = text(file);
    if (!toml) continue;
    const t = parseModsToml(toml);
    // An old-style NeoForge jar (1.20.2–1.20.4) only has mods.toml, but depends on "neoforge".
    const target: ModLoader = loader === "forge" && t.deps.some((d) => d.id === "neoforge") && !variants.neoforge ? "neoforge" : loader;
    const v: Variant = { ids: t.mods.map((m) => m.id), deps: [] };
    name ??= t.mods[0]?.name;
    version ??= t.mods[0]?.version;
    const own = new Set(v.ids);
    for (const d of t.deps) {
      if (!d.required) continue;
      if (d.id === "minecraft") {
        if (d.range && !d.range.includes("${")) {
          v.mc = d.range;
          v.mcStyle = "maven";
        }
      } else if (!own.has(d.id)) v.deps.push(d.id);
    }
    if (!variants[target]) variants[target] = v;
  }

  // Old Forge (1.12 and older)
  const mcmod = text("mcmod.info");
  if (mcmod && !Object.keys(variants).length) {
    try {
      const raw = JSON.parse(mcmod.replace(/\n/g, " "));
      const list: any[] = Array.isArray(raw) ? raw : raw.modList ?? [];
      const v: Variant = { ids: [], deps: [] };
      for (const m of list) {
        if (m.modid) v.ids.push(String(m.modid));
        name ??= m.name;
        version ??= m.version;
        if (!v.mc && typeof m.mcversion === "string" && /^\d+\.\d+(\.\d+)?$/.test(m.mcversion)) {
          v.mc = m.mcversion;
          v.mcStyle = "plain";
        }
        for (const d of m.requiredMods ?? []) v.deps.push(String(d).split("@")[0]);
      }
      variants.forge = v;
    } catch {
      /* ignore */
    }
  }

  // Bundled jars: their ids count as provided by this jar, for the same loader.
  const addNested = (inner: string, only?: ModLoader[]) => {
    if (!inner || depth > 2) return;
    const e = zip.getEntry(inner);
    if (!e) return;
    try {
      const child = readModMeta(new AdmZip(e.getData()), depth + 1);
      if (!child) return;
      for (const [l, cv] of Object.entries(child.variants) as [ModLoader, Variant][]) {
        if (only && !only.includes(l)) continue;
        const v = (variants[l] ??= { ids: [], deps: [] }); // a wrapper jar (e.g. Kotlin for Forge) gets its loaders from inside
        v.ids.push(...cv.ids);
        if (!v.mc && cv.mc && !only) {
          v.mc = cv.mc;
          v.mcStyle = cv.mcStyle;
        }
        name ??= child.name;
        version ??= child.version;
      }
    } catch {
      /* ignore */
    }
  };
  for (const n of nestedFabric) addNested(n, ["fabric", "quilt"]);
  try {
    const jj = JSON.parse(text("META-INF/jarjar/metadata.json") ?? "{}");
    const wrapper = !Object.keys(variants).length;
    for (const j of jj.jars ?? []) addNested(String(j.path ?? ""), wrapper ? undefined : (["forge", "neoforge"] as ModLoader[]));
  } catch {
    /* ignore */
  }

  const loaders = Object.keys(variants) as ModLoader[];
  if (!loaders.length) return null;
  for (const v of Object.values(variants) as Variant[]) {
    v.ids = [...new Set(v.ids)];
    const own = new Set(v.ids);
    v.deps = [...new Set(v.deps)].filter((d) => !BUILT_IN.has(d) && !own.has(d));
  }
  const first = variants[loaders[0]]!;
  return {
    name,
    version,
    loaders,
    variants,
    ids: [...new Set(loaders.flatMap((l) => variants[l]!.ids))],
    mc: first.mc,
    mcStyle: first.mcStyle,
  };
}

/** The part of a jar this loader would read, or null if it can't load the jar. */
export function variantFor(mod: ModMeta, loader: LoaderType, mcVersion: string): Variant | null {
  const v = mod.variants;
  switch (loader) {
    case "fabric": return v.fabric ?? null;
    case "quilt": return v.quilt ?? v.fabric ?? null;
    case "forge": return v.forge ?? null;
    // NeoForge for 1.20.1 still loads Forge mods.
    case "neoforge": return v.neoforge ?? (mcVersion === "1.20.1" ? v.forge ?? null : null);
    default: return null;
  }
}

/** Just enough TOML for mods.toml: [[mods]] ids/names and [[dependencies.x]] entries. */
export function parseModsToml(src: string) {
  const mods: { id: string; name?: string; version?: string }[] = [];
  const deps: { id: string; required: boolean; range?: string }[] = [];
  let table = "";
  let cur: Record<string, string> = {};
  const flush = () => {
    if (table === "mods" && cur.modId) mods.push({ id: cur.modId, name: cur.displayName, version: cur.version });
    if (table.startsWith("dependencies") && cur.modId) {
      const type = (cur.type ?? "").toLowerCase();
      const required = type ? type === "required" : cur.mandatory === "true";
      const side = (cur.side ?? "BOTH").toUpperCase();
      deps.push({ id: cur.modId, required: required && side !== "SERVER", range: cur.versionRange });
    }
    cur = {};
  };
  const lines = src.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line || line.startsWith("#")) continue;
    const header = line.match(/^\[\[?\s*([^\]]+?)\s*\]\]?/);
    if (header) {
      flush();
      table = header[1];
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.*)$/);
    if (!kv) continue;
    let value = kv[2].trim();
    // Multi-line strings (descriptions): skip to the closing quotes.
    const triple = value.startsWith("'''") ? "'''" : value.startsWith('"""') ? '"""' : null;
    if (triple) {
      let rest = value.slice(3);
      while (!rest.includes(triple) && i + 1 < lines.length) rest += "\n" + lines[++i];
      value = rest.slice(0, rest.indexOf(triple));
    } else {
      const quoted = value.match(/^"((?:[^"\\]|\\.)*)"|^'([^']*)'/);
      value = quoted ? quoted[1] ?? quoted[2] : value.replace(/\s+#.*$/, "");
    }
    cur[kv[1]] = value;
  }
  flush();
  return { mods, deps };
}

function stripJsonComments(s: string) {
  // fabric.mod.json allows nothing fancy, but a few mods ship stray control characters or comments.
  return s.replace(/^\s*\/\/.*$/gm, "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
}

// ---------- Minecraft version ranges ----------

interface Ver { nums: number[]; pre: boolean }

function parseVer(v: string): Ver | null {
  const m = v.trim().match(/^(\d+(?:\.\d+)*)(-.*)?$/); // "1.21-" = before every 1.21 pre-release
  if (!m) return null;
  return { nums: m[1].split(".").map(Number), pre: !!m[2] };
}

function cmp(a: Ver, b: Ver): number {
  for (let i = 0; i < Math.max(a.nums.length, b.nums.length); i++) {
    const d = (a.nums[i] ?? 0) - (b.nums[i] ?? 0);
    if (d) return d;
  }
  return a.pre === b.pre ? 0 : a.pre ? -1 : 1;
}

/**
 * Does Minecraft `version` satisfy the mod's requirement? Null when we can't tell
 * (snapshots, placeholders, syntax we don't know), so the check stays quiet instead of guessing.
 */
export function mcMatches(range: string | undefined, style: ModMeta["mcStyle"], version: string): boolean | null {
  if (!range) return null;
  const v = parseVer(version);
  if (!v) return null;
  try {
    if (style === "maven") {
      // Forge/NeoForge mods often say "1.21 only" yet run fine on 1.21.1: only a different
      // version family (1.20 vs 1.21) counts as a mismatch.
      const r = mavenMatches(range, v);
      if (r !== false) return r;
      const fam = (x: string) => x.split(".").slice(0, 2).join(".");
      const bounds = range.replace(/,\s*[^,\]\)]+\)/g, ""); // an exclusive upper bound ("…,1.21)") isn't a supported version
      return (bounds.match(/\d+\.\d+(?:\.\d+)?/g) ?? []).some((n) => fam(n) === fam(version)) ? null : false;
    }
    if (style === "plain") {
      const r = parseVer(range);
      return r ? r.nums[0] === v.nums[0] && r.nums[1] === v.nums[1] : null;
    }
    return fabricMatches(range, v);
  } catch {
    return null;
  }
}

function fabricMatches(range: string, v: Ver): boolean | null {
  const alternatives = range.split("||").map((s) => s.trim()).filter(Boolean);
  let anyUnknown = false;
  for (const alt of alternatives) {
    let ok = true;
    let unknown = false;
    for (const pred of alt.split(/\s+/)) {
      const r = fabricPredicate(pred, v);
      if (r === null) unknown = true;
      if (r === false) ok = false;
    }
    if (ok && !unknown) return true;
    if (ok && unknown) anyUnknown = true;
  }
  return anyUnknown ? null : false;
}

function fabricPredicate(pred: string, v: Ver): boolean | null {
  if (pred === "*" || pred === "") return true;
  const m = pred.match(/^(>=|<=|>|<|=|~|\^)?(.+)$/)!;
  const op = m[1] ?? "=";
  let target = m[2];
  // Wildcards: 1.20.x / 1.20.*
  if (/[.](x|X|\*)$/.test(target)) {
    const prefix = parseVer(target.replace(/[.](x|X|\*)$/, ""));
    if (!prefix) return null;
    return prefix.nums.every((n, i) => v.nums[i] === n);
  }
  const t = parseVer(target);
  if (!t) return null; // e.g. snapshot ids like 24w14a
  const c = cmp(v, t);
  switch (op) {
    case ">=": return c >= 0;
    case "<=": return c <= 0;
    case ">": return c > 0;
    case "<": return c < 0;
    case "~": return c >= 0 && v.nums[0] === t.nums[0] && (v.nums[1] ?? 0) === (t.nums[1] ?? 0);
    case "^": return c >= 0 && v.nums[0] === t.nums[0];
    default: return c === 0;
  }
}

/**
 * Maven ranges as Forge uses them: "[1.20.1,1.21)", "[1.20.1]", several joined by commas.
 * A bare version ("1.21.1") is only a recommendation to Forge, which loads the mod anyway and
 * usually crashes, so we read it as "same 1.x major version".
 */
function mavenMatches(range: string, v: Ver): boolean | null {
  const r = range.trim();
  if (!/[\[\(]/.test(r)) {
    const bare = parseVer(r);
    return bare ? bare.nums[0] === v.nums[0] && (bare.nums[1] ?? 0) === (v.nums[1] ?? 0) : null;
  }
  const parts = r.match(/[\[\(][^\]\)]*[\]\)]/g);
  if (!parts) return null;
  for (const p of parts) {
    const lowInc = p[0] === "[";
    const highInc = p[p.length - 1] === "]";
    const inner = p.slice(1, -1);
    const [lo, hi] = inner.includes(",") ? inner.split(",").map((s) => s.trim()) : [inner.trim(), inner.trim()];
    const loV = lo ? parseVer(lo) : null;
    const hiV = hi ? parseVer(hi) : null;
    if ((lo && !loV) || (hi && !hiV)) return null;
    const okLo = !loV || (lowInc ? cmp(v, loV) >= 0 : cmp(v, loV) > 0);
    const okHi = !hiV || (highInc ? cmp(v, hiV) <= 0 : cmp(v, hiV) < 0);
    if (okLo && okHi) return true;
  }
  return false;
}

/** A short "1.20.1" style label for a requirement, for messages like "Made for Minecraft 1.20.1". */
export function mcLabel(range: string | undefined): string {
  if (!range) return "";
  const nums = range.match(/\d+\.\d+(?:\.\d+)?/g);
  if (!nums) return range;
  const uniq = [...new Set(nums)];
  if (/^\s*[\[\(]/.test(range) && uniq.length === 2) return `${uniq[0]}–${uniq[1]}`;
  return uniq.length > 2 ? `${uniq[0]}–${uniq[uniq.length - 1]}` : uniq.join(", ");
}

/** Can an instance with this loader load this jar? */
export function loaderFits(mod: ModMeta, loader: LoaderType, mcVersion: string): boolean {
  return !!variantFor(mod, loader, mcVersion);
}
