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

export interface ModMeta {
  /** Mod ids this jar provides (its own, "provides", and jars bundled inside it). */
  ids: string[];
  name?: string;
  version?: string;
  /** Loaders the jar has metadata for. */
  loaders: Exclude<LoaderType, "vanilla">[];
  /** Minecraft version requirement, as written by the mod ("~1.21", "[1.20.1,1.21)"). */
  mc?: string;
  mcStyle?: "fabric" | "maven" | "plain";
  /** Required mods (by id). */
  deps: string[];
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
    return e ? e.getData().toString("utf8").replace(/^﻿/, "") : null;
  };
  const meta: ModMeta = { ids: [], loaders: [], deps: [] };
  let found = false;

  // Fabric
  const fabric = text("fabric.mod.json");
  if (fabric) {
    try {
      const j = JSON.parse(stripJsonComments(fabric));
      found = true;
      meta.loaders.push("fabric", "quilt");
      if (j.id) meta.ids.push(String(j.id));
      meta.name ??= j.name;
      meta.version ??= j.version;
      for (const p of j.provides ?? []) meta.ids.push(String(p));
      const deps = j.depends ?? {};
      for (const [id, range] of Object.entries(deps)) {
        if (id === "minecraft") {
          meta.mc = Array.isArray(range) ? range.join(" || ") : String(range);
          meta.mcStyle = "fabric";
        } else meta.deps.push(id);
      }
      for (const jar of j.jars ?? []) nested(String(jar.file ?? ""));
    } catch {
      /* broken json: ignore this part */
    }
  }

  // Quilt
  const quilt = text("quilt.mod.json");
  if (quilt) {
    try {
      const q = JSON.parse(quilt).quilt_loader ?? {};
      found = true;
      if (!meta.loaders.includes("quilt")) meta.loaders.push("quilt");
      if (q.id) meta.ids.push(String(q.id));
      meta.name ??= q.metadata?.name;
      meta.version ??= q.version;
      for (const p of q.provides ?? []) meta.ids.push(String(typeof p === "string" ? p : p.id));
      for (const d of q.depends ?? []) {
        const id = typeof d === "string" ? d : d.id;
        if (!id || (typeof d === "object" && d.optional)) continue;
        if (id === "minecraft") {
          const v = typeof d === "object" ? d.versions : undefined;
          if (v) {
            meta.mc = Array.isArray(v) ? v.join(" || ") : typeof v === "string" ? v : undefined;
            meta.mcStyle = "fabric";
          }
        } else meta.deps.push(String(id));
      }
      for (const jar of q.jars ?? []) nested(String(jar));
    } catch {
      /* ignore */
    }
  }

  // NeoForge / Forge (1.13+)
  for (const [file, loader] of [["META-INF/neoforge.mods.toml", "neoforge"], ["META-INF/mods.toml", "forge"]] as const) {
    const toml = text(file);
    if (!toml) continue;
    found = true;
    const t = parseModsToml(toml);
    if (!meta.loaders.includes(loader)) meta.loaders.push(loader);
    if (t.deps.some((d) => d.id === "neoforge") && !meta.loaders.includes("neoforge")) meta.loaders.push("neoforge");
    meta.ids.push(...t.mods.map((m) => m.id));
    meta.name ??= t.mods[0]?.name;
    meta.version ??= t.mods[0]?.version;
    const ownIds = new Set(t.mods.map((m) => m.id));
    for (const d of t.deps) {
      if (!d.required) continue;
      if (d.id === "minecraft") {
        if (d.range && !d.range.includes("${")) {
          meta.mc = d.range;
          meta.mcStyle = "maven";
        }
      } else if (!ownIds.has(d.id)) meta.deps.push(d.id);
    }
    // Bundled jars (jar-in-jar) are listed in META-INF/jarjar/metadata.json
    try {
      const jj = JSON.parse(text("META-INF/jarjar/metadata.json") ?? "{}");
      for (const j of jj.jars ?? []) nested(String(j.path ?? ""));
    } catch {
      /* ignore */
    }
  }

  // Old Forge (1.12 and older)
  const mcmod = text("mcmod.info");
  if (mcmod && !found) {
    try {
      const raw = JSON.parse(mcmod.replace(/\n/g, " "));
      const list: any[] = Array.isArray(raw) ? raw : raw.modList ?? [];
      found = true;
      meta.loaders.push("forge");
      for (const m of list) {
        if (m.modid) meta.ids.push(String(m.modid));
        meta.name ??= m.name;
        meta.version ??= m.version;
        if (!meta.mc && typeof m.mcversion === "string" && /^\d+\.\d+(\.\d+)?$/.test(m.mcversion)) {
          meta.mc = m.mcversion;
          meta.mcStyle = "plain";
        }
        for (const d of m.requiredMods ?? []) meta.deps.push(String(d).split("@")[0]);
      }
    } catch {
      /* ignore */
    }
  }

  if (!found) return null;
  meta.ids = [...new Set(meta.ids)];
  const own = new Set(meta.ids);
  meta.deps = [...new Set(meta.deps)].filter((d) => !BUILT_IN.has(d) && !own.has(d));
  return meta;

  function nested(inner: string) {
    if (!inner || depth > 2) return;
    const e = zip.getEntry(inner);
    if (!e) return;
    try {
      const child = readModMeta(new AdmZip(e.getData()), depth + 1);
      if (child) meta.ids.push(...child.ids);
    } catch {
      /* ignore */
    }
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
    if (style === "maven") return mavenMatches(range, v);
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

/** Can an instance with this loader load a jar made for these loaders? */
export function loaderFits(mod: ModMeta, loader: LoaderType, mcVersion: string): boolean {
  if (loader === "vanilla") return false;
  if (mod.loaders.includes(loader)) return true;
  // NeoForge for 1.20.1 still loads Forge mods.
  return loader === "neoforge" && mod.loaders.includes("forge") && mcVersion === "1.20.1";
}
