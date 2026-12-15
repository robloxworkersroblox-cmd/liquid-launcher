import fs from "fs";
import path from "path";
import crypto from "crypto";
import AdmZip from "adm-zip";
import { Paths } from "./core/paths";
import { Instance } from "./core/instances";
import { API, CONTENT_TYPES, contentDirName, ContentManager, mrGet, MrVersion } from "./modrinth";
import { listLoaderVersions } from "./loaders";

/**
 * Share an instance as a standard Modrinth modpack (.mrpack): mods, resource packs and shaders
 * from Modrinth are listed as downloads; files added by hand and configs/settings go inside.
 * CurseForge files are left out (CurseForge doesn't allow passing its files on).
 * Worlds, screenshots, logs and saved logins are never included.
 */

// Folders and files from the game folder that are worth sharing.
const SHARE_DIRS = ["config", "defaultconfigs", "kubejs", "scripts", "global_packs"];
const SHARE_FILES = ["options.txt", "optionsof.txt", "optionsshaders.txt"];

async function loaderDeps(inst: Instance): Promise<Record<string, string>> {
  const deps: Record<string, string> = { minecraft: inst.mcVersion };
  if (inst.loader === "vanilla") return deps;
  let v = inst.loaderVersion;
  // "Latest" instances: the installed profile id says which version that was.
  if (!v && inst.versionId) {
    const m = inst.versionId.match(inst.loader === "fabric" ? /fabric-loader-([^-]+)-/ : inst.loader === "quilt" ? /quilt-loader-([^-]+)-/ : /^$/);
    if (m) v = m[1];
  }
  if (!v) v = (await listLoaderVersions(inst.loader, inst.mcVersion)).find((x) => x.stable)?.version ?? (await listLoaderVersions(inst.loader, inst.mcVersion))[0]?.version;
  if (!v) throw new Error("Couldn't find the loader version for this instance");
  if (inst.loader === "forge") v = v.startsWith(`${inst.mcVersion}-`) ? v.slice(inst.mcVersion.length + 1) : v;
  const key = { fabric: "fabric-loader", quilt: "quilt-loader", forge: "forge", neoforge: "neoforge" }[inst.loader];
  deps[key] = v;
  return deps;
}

export async function exportInstance(paths: Paths, content: ContentManager, inst: Instance, dest: string): Promise<{ files: number; skippedCurseForge: string[] }> {
  const gameDir = paths.instanceGameDir(inst.id);
  const zip = new AdmZip();
  const files: unknown[] = [];
  const skippedCurseForge: string[] = [];

  for (const type of CONTENT_TYPES) {
    const items = content.list(inst, type).filter((i) => i.enabled);
    const mr = items.filter((i) => i.meta && i.meta.source !== "curseforge");
    const versions = mr.length
      ? await mrGet<MrVersion[]>(`${API}/versions?ids=${encodeURIComponent(JSON.stringify([...new Set(mr.map((i) => i.meta!.versionId))]))}`)
      : [];
    const byId = new Map(versions.map((v) => [v.id, v]));
    for (const item of items) {
      const rel = `${contentDirName(type)}/${item.filename}`;
      const full = path.join(gameDir, rel);
      if (item.meta?.source === "curseforge") {
        skippedCurseForge.push(item.meta.title ?? item.filename);
        continue;
      }
      const v = item.meta ? byId.get(item.meta.versionId) : undefined;
      const f = v?.files.find((x) => x.filename === item.filename) ?? v?.files.find((x) => x.primary);
      if (v && f && f.hashes.sha512) {
        files.push({
          path: rel,
          hashes: { sha1: f.hashes.sha1, sha512: f.hashes.sha512 },
          env: { client: "required", server: type === "mod" ? "required" : "unsupported" },
          downloads: [f.url],
          fileSize: f.size,
        });
      } else {
        zip.addLocalFile(full, `overrides/${contentDirName(type)}`); // added by hand: goes inside the pack
      }
    }
  }

  for (const d of SHARE_DIRS) {
    const full = path.join(gameDir, d);
    if (fs.existsSync(full) && fs.statSync(full).isDirectory()) zip.addLocalFolder(full, `overrides/${d}`);
  }
  for (const f of SHARE_FILES) {
    const full = path.join(gameDir, f);
    if (fs.existsSync(full)) zip.addLocalFile(full, "overrides");
  }

  const index = {
    formatVersion: 1,
    game: "minecraft",
    versionId: crypto.randomBytes(4).toString("hex"),
    name: inst.name,
    summary: "Shared from Liquid Launcher",
    files,
    dependencies: await loaderDeps(inst),
  };
  zip.addFile("modrinth.index.json", Buffer.from(JSON.stringify(index, null, 2)));
  zip.writeZip(dest);
  return { files: files.length, skippedCurseForge };
}
