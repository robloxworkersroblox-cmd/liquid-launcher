import fs from "fs";
import path from "path";
import AdmZip from "adm-zip";
import { Instance } from "./core/instances";
import { API, ContentManager, ContentType, HEADERS } from "./modrinth";
import { FileInfo, inspectFile, loaderFits, mcLabel, mcMatches, ModMeta, readModMeta, Variant, variantFor } from "./modfiles";

/**
 * The pre-launch check ("these mods won't work, fix it?") and installing files
 * opened with the launcher ("Open with → Liquid Launcher").
 */

export type ModIssue =
  | { kind: "noloader"; count: number }
  | { kind: "loader"; file: string; name: string; loaders: string[]; id?: string }
  | { kind: "version"; file: string; name: string; wants: string; id?: string }
  | { kind: "missing"; id: string; name: string; neededBy: string[]; fixable: boolean };

export interface FixResult {
  fixed: string[]; // updated to a working version or downloaded
  disabled: string[]; // no working version found: turned off
  failed: string[]; // missing mods we couldn't find
  manual: { name: string; url: string }[]; // CurseForge files the author only allows from their site
}

/** How a file fits an instance: "ok", or why not. Null when we can't tell. */
export type Fit = "ok" | "loader" | "version" | "noloader" | null;

// Common mod ids whose Modrinth project slug is different.
const SLUG_FOR: Record<string, string> = {
  fabric: "fabric-api",
  "cloth-config2": "cloth-config",
  cloth_config: "cloth-config",
  owo: "owo-lib",
  forgeconfigapiport: "forge-config-api-port",
  kotlinforforge: "kotlin-for-forge",
  yet_another_config_lib_v3: "yacl",
  yet_another_config_lib: "yacl",
  puzzleslib: "puzzles-lib",
  resourcefullib: "resourceful-lib",
  bookshelf: "bookshelf-lib",
  playeranimator: "playeranimator",
  creativecore: "creativecore",
  supermartijn642corelib: "supermartijn642s-core-lib",
  supermartijn642configlib: "supermartijn642s-config-lib",
  fusion: "fusion-connected-textures",
  zeta: "zeta",
  moonlight: "moonlight",
  lithostitched: "lithostitched",
  "fabric-language-kotlin": "fabric-language-kotlin",
};

function slugCandidates(id: string): string[] {
  // Fabric API is split into modules (fabric-networking-api-v1, ...) that all come from one download.
  if (/^fabric-.+-v\d+$/.test(id) || id === "fabric-api-base" || id === "fabric") return ["fabric-api"];
  const out = [SLUG_FOR[id], id, id.replace(/_/g, "-"), id.replace(/[_-]/g, "")].filter(Boolean) as string[];
  return [...new Set(out)];
}

interface DepProject { id: string; slug: string; title: string; loaders: string[]; project_type: string }

export class ModChecker {
  private cache = new Map<string, { key: string; meta: ModMeta | null }>();
  private projects = new Map<string, DepProject | null>();

  constructor(private content: ContentManager) {}

  /** Metadata of every enabled jar in the instance's mods folder (cached by size and date). */
  private async scan(instance: Instance) {
    const dir = this.content.folder(instance, "mod");
    if (!fs.existsSync(dir)) return [];
    const out: { file: string; meta: ModMeta | null }[] = [];
    for (const file of fs.readdirSync(dir)) {
      if (!file.toLowerCase().endsWith(".jar")) continue;
      const full = path.join(dir, file);
      let st: fs.Stats;
      try {
        st = fs.statSync(full);
      } catch {
        continue;
      }
      if (!st.isFile()) continue;
      const key = `${st.size}:${st.mtimeMs}`;
      let hit = this.cache.get(full);
      if (!hit || hit.key !== key) {
        let meta: ModMeta | null = null;
        try {
          meta = readModMeta(new AdmZip(await fs.promises.readFile(full)));
        } catch {
          /* not a readable jar */
        }
        hit = { key, meta };
        this.cache.set(full, hit);
      }
      out.push({ file, meta: hit.meta });
    }
    return out;
  }

  /** Enabled mod jars with their names and ids (for the crash helper). */
  async modsInfo(instance: Instance): Promise<{ file: string; name: string; ids: string[] }[]> {
    return (await this.scan(instance)).map((m) => ({ file: m.file, name: (m.meta?.name || m.file).trim(), ids: m.meta?.ids ?? [] }));
  }

  /** Finds the Modrinth project for a missing mod id. Cached; null if there's none. */
  private async project(id: string): Promise<DepProject | null> {
    if (this.projects.has(id)) return this.projects.get(id)!;
    let found: DepProject | null = null;
    for (const slug of slugCandidates(id)) {
      try {
        const res = await fetch(`${API}/project/${encodeURIComponent(slug)}`, { headers: HEADERS, signal: AbortSignal.timeout(6000) });
        if (!res.ok) continue;
        const p = (await res.json()) as DepProject;
        if (p.project_type === "mod") {
          found = p;
          break;
        }
      } catch {
        this.projects.set(id, null);
        return null; // offline: don't keep trying
      }
    }
    if (!found) found = await this.searchProject(id);
    this.projects.set(id, found);
    return found;
  }

  /** Last try: a Modrinth search whose top hits have a slug or title matching the id ("mezz_config" → MezzConfig). */
  private async searchProject(id: string): Promise<DepProject | null> {
    const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
    try {
      const qs = new URLSearchParams({ query: id.replace(/[_-]/g, " "), facets: JSON.stringify([["project_type:mod"]]), limit: "10" });
      const res = await fetch(`${API}/search?${qs}`, { headers: HEADERS, signal: AbortSignal.timeout(6000) });
      if (!res.ok) return null;
      const hits = ((await res.json()) as { hits: { project_id: string; slug: string; title: string; categories: string[] }[] }).hits;
      const hit = hits.find((h) => norm(h.slug) === norm(id) || norm(h.title) === norm(id));
      if (!hit) return null;
      const p = await fetch(`${API}/project/${hit.project_id}`, { headers: HEADERS, signal: AbortSignal.timeout(6000) });
      return p.ok ? ((await p.json()) as DepProject) : null;
    } catch {
      return null;
    }
  }

  async check(instance: Instance): Promise<ModIssue[]> {
    const mods = await this.scan(instance);
    if (!mods.length) return [];
    if (instance.loader === "vanilla") return [{ kind: "noloader", count: mods.length }];

    const issues: ModIssue[] = [];
    const working: { file: string; meta: ModMeta; v: Variant }[] = [];
    for (const { file, meta } of mods) {
      if (!meta) continue; // libraries without metadata: nothing to judge
      const name = (meta.name || file).trim();
      const v = variantFor(meta, instance.loader, instance.mcVersion);
      if (!v) {
        issues.push({ kind: "loader", file, name, id: meta.ids[0], loaders: meta.loaders.filter((l) => l !== "quilt" || !meta.loaders.includes("fabric")) });
        continue;
      }
      if (mcMatches(v.mc, v.mcStyle, instance.mcVersion) === false) {
        issues.push({ kind: "version", file, name, id: v.ids[0], wants: mcLabel(v.mc) });
        continue;
      }
      working.push({ file, meta, v });
    }

    // Missing dependencies, counted only for mods that will actually load.
    const provided = new Set(working.flatMap((m) => m.v.ids));
    // Quilt's Fabric API (QFAPI) stands in for Fabric API.
    if (provided.has("quilted_fabric_api")) provided.add("fabric-api");
    const needed = new Map<string, string[]>();
    for (const m of working) {
      for (const dep of m.v.deps) {
        const key = /^fabric-.+-v\d+$/.test(dep) || dep === "fabric-api-base" || dep === "fabric" ? "fabric-api" : dep;
        if (provided.has(dep) || provided.has(key)) continue;
        needed.set(key, [...(needed.get(key) ?? []), (m.meta.name || m.file).trim()]);
      }
    }
    await Promise.all(
      [...needed].map(async ([id, by]) => {
        const p = await this.project(id);
        const fixable = !!p && p.loaders.some((l) => l === instance.loader || (instance.loader === "quilt" && l === "fabric"));
        issues.push({ kind: "missing", id, name: p?.title ?? id, neededBy: [...new Set(by)], fixable });
      }),
    );
    return issues;
  }

  /** Swaps broken mods for working versions (or turns them off) and downloads missing ones. */
  async fix(instance: Instance, issues: ModIssue[], log: (msg: string) => void): Promise<FixResult> {
    const result: FixResult = { fixed: [], disabled: [], failed: [], manual: [] };
    const bad = issues.filter((i): i is Extract<ModIssue, { file: string }> => i.kind === "loader" || i.kind === "version");
    if (bad.length) {
      try {
        await this.content.identify(instance); // recognise hand-added files so we can look for the right version
      } catch {
        /* offline: they'll just be turned off */
      }
    }
    for (const issue of bad) {
      const item = this.content.list(instance, "mod").find((m) => m.filename === issue.file && m.enabled);
      if (!item) continue;
      let replaced = false;
      // Known file → its project; otherwise look the mod up by its id (works even if the hash lookup is down).
      const projectId = item.meta?.projectId ?? (issue.id ? (await this.project(issue.id))?.id : undefined);
      if (projectId) {
        try {
          const r = await this.content.install(instance, "mod", projectId, log);
          result.manual.push(...r.manual);
          // Replaced only if the old file is gone (the site may still list the same file as compatible).
          const oldFile = path.join(this.content.folder(instance, "mod"), issue.file);
          replaced = !r.manual.length && (!fs.existsSync(oldFile) || r.installed.length > 0);
          if (replaced && fs.existsSync(oldFile)) this.content.setEnabled(instance, "mod", issue.file, false); // the working version is in; keep the old one off
        } catch (err) {
          log(`No working version of ${issue.name}: ${(err as Error).message}`);
        }
      }
      if (replaced) result.fixed.push(issue.name);
      else {
        if (fs.existsSync(path.join(this.content.folder(instance, "mod"), issue.file))) {
          this.content.setEnabled(instance, "mod", issue.file, false);
        }
        result.disabled.push(issue.name);
      }
    }
    for (const issue of issues) {
      if (issue.kind !== "missing") continue;
      const p = issue.fixable ? await this.project(issue.id) : null;
      if (!p) {
        result.failed.push(issue.name);
        continue;
      }
      try {
        const r = await this.content.install(instance, "mod", p.id, log);
        result.manual.push(...r.manual);
        if (r.installed.length) result.fixed.push(p.title);
        else result.failed.push(p.title);
      } catch (err) {
        log(`Couldn't get ${p.title}: ${(err as Error).message}`);
        result.failed.push(p.title);
      }
    }
    return result;
  }

  /** How an opened file fits each instance, for the "Install to which instance?" picker. */
  fitFor(info: FileInfo, instance: Instance): Fit {
    if (info.kind !== "mod" || !info.mod) return info.kind === "unknown" ? null : "ok";
    if (instance.loader === "vanilla") return "noloader";
    const v = variantFor(info.mod, instance.loader, instance.mcVersion);
    if (!v) return "loader";
    if (mcMatches(v.mc, v.mcStyle, instance.mcVersion) === false) return "version";
    return "ok";
  }

  /**
   * Copies an opened mod / resource pack / shader into an instance. For mods, older copies
   * of the same mod are removed, so two versions don't crash the game.
   */
  async installFile(file: string, instance: Instance): Promise<{ kind: ContentType; name: string; replaced: string[] }> {
    const info = inspectFile(file);
    if (info.kind !== "mod" && info.kind !== "resourcepack" && info.kind !== "shader") throw new Error("This file can't be added to an instance");
    const replaced: string[] = [];
    // Replace older copies only when the new file can actually load here, so a wrong download never removes a working mod.
    if (info.kind === "mod" && info.mod && loaderFits(info.mod, instance.loader, instance.mcVersion)) {
      const ids = new Set(info.mod.ids.slice(0, 1)); // the mod's own id, not the libraries it bundles
      for (const m of await this.scan(instance)) {
        if (m.file.toLowerCase() === info.name.toLowerCase()) continue;
        if (m.meta?.ids[0] && ids.has(m.meta.ids[0])) {
          this.content.remove(instance, "mod", m.file);
          replaced.push(m.file);
        }
      }
    }
    this.content.importFile(instance, info.kind, file);
    try {
      await this.content.identify(instance);
    } catch {
      /* offline: shows the file name */
    }
    return { kind: info.kind, name: info.mod?.name || info.name, replaced };
  }
}
