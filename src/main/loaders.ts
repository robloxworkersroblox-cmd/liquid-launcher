import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import AdmZip from "adm-zip";
import { Paths } from "./core/paths";
import { downloadFile, fetchJson, fetchText } from "./core/http";
import { Instance, LoaderType } from "./core/instances";
import { mavenPath, VersionJson } from "./core/versions";

export interface LoaderVersion {
  version: string;
  stable: boolean;
}

interface Hooks {
  progress: (stage: string, done: number, total: number) => void;
  log: (line: string) => void;
}

const FABRIC_META = "https://meta.fabricmc.net/v2";
const QUILT_META = "https://meta.quiltmc.org/v3";
const FORGE_MAVEN = "https://maven.minecraftforge.net/net/minecraftforge/forge";
const NEOFORGE_MAVEN = "https://maven.neoforged.net/releases/net/neoforged/neoforge";

function mavenVersions(xml: string): string[] {
  return [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1]);
}

/** NeoForge numbers releases after the game: MC 1.21.1 -> "21.1.x", 1.21 -> "21.0.x". */
function neoforgePrefix(mc: string): string {
  const parts = mc.split(".");
  if (parts[0] === "1") return `${parts[1]}.${parts[2] ?? "0"}.`;
  return `${mc}.`;
}

export async function listLoaderVersions(loader: LoaderType, mc: string): Promise<LoaderVersion[]> {
  switch (loader) {
    case "vanilla":
      return [];
    case "fabric": {
      const list = await fetchJson<{ loader: { version: string; stable: boolean } }[]>(
        `${FABRIC_META}/versions/loader/${encodeURIComponent(mc)}`,
      );
      return list.map((e) => ({ version: e.loader.version, stable: e.loader.stable }));
    }
    case "quilt": {
      const list = await fetchJson<{ loader: { version: string } }[]>(`${QUILT_META}/versions/loader/${encodeURIComponent(mc)}`);
      return list.map((e) => ({ version: e.loader.version, stable: !/beta|alpha|pre|rc/i.test(e.loader.version) }));
    }
    case "forge": {
      const all = mavenVersions(await fetchText(`${FORGE_MAVEN}/maven-metadata.xml`));
      return all
        .filter((v) => v.startsWith(`${mc}-`))
        .reverse()
        .map((v) => ({ version: v, stable: true }));
    }
    case "neoforge": {
      const prefix = neoforgePrefix(mc);
      const all = mavenVersions(await fetchText(`${NEOFORGE_MAVEN}/maven-metadata.xml`));
      return all
        .filter((v) => v.startsWith(prefix))
        .reverse()
        .map((v) => ({ version: v, stable: !v.includes("beta") }));
    }
  }
}

async function pickVersion(instance: Instance): Promise<string> {
  if (instance.loaderVersion) return instance.loaderVersion;
  const versions = await listLoaderVersions(instance.loader, instance.mcVersion);
  const pick = versions.find((v) => v.stable) ?? versions[0];
  if (!pick) throw new Error(`No ${instance.loader} release exists for Minecraft ${instance.mcVersion}`);
  return pick.version;
}

function saveProfile(paths: Paths, profile: VersionJson): string {
  fs.mkdirSync(paths.versionDir(profile.id), { recursive: true });
  fs.writeFileSync(paths.versionJson(profile.id), JSON.stringify(profile, null, 2));
  return profile.id;
}

/** Runs a Forge/NeoForge installer jar headlessly against our data folder. */
async function runInstaller(paths: Paths, java: string, installer: string, hooks: Hooks): Promise<void> {
  // The installers refuse to run without a vanilla-launcher profile file present.
  const profiles = path.join(paths.root, "launcher_profiles.json");
  if (!fs.existsSync(profiles)) fs.writeFileSync(profiles, JSON.stringify({ profiles: {} }));

  // Prefer the console java binary so installer output is captured.
  const consoleJava = java.replace(/javaw\.exe$/i, "java.exe");
  const exe = fs.existsSync(consoleJava) ? consoleJava : java;

  hooks.progress("Running mod loader installer", 0, 1);
  await new Promise<void>((resolve, reject) => {
    const child = spawn(exe, ["-jar", installer, "--installClient", paths.root], { cwd: paths.cache });
    const onData = (b: Buffer) => b.toString().split(/\r?\n/).filter(Boolean).forEach((l) => hooks.log(`[installer] ${l}`));
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`Installer exited with code ${code}`))));
  });
  hooks.progress("Running mod loader installer", 1, 1);
}

async function installForgeLike(paths: Paths, instance: Instance, java: string, hooks: Hooks): Promise<string> {
  const v = await pickVersion(instance);
  const isNeo = instance.loader === "neoforge";
  const url = isNeo
    ? `${NEOFORGE_MAVEN}/${v}/neoforge-${v}-installer.jar`
    : `${FORGE_MAVEN}/${v}/forge-${v}-installer.jar`;
  const installer = path.join(paths.cache, "installers", path.basename(url));
  hooks.progress("Downloading mod loader installer", 0, 1);
  await downloadFile({ url, dest: installer });

  const zip = new AdmZip(installer);
  const installProfile = JSON.parse(zip.readAsText("install_profile.json"));

  // Old Forge (1.12.2 and earlier): the profile embeds the version JSON and a universal jar.
  if (installProfile.versionInfo) {
    const info = installProfile.versionInfo as VersionJson;
    const { path: coords, filePath } = installProfile.install as { path: string; filePath: string };
    const dest = path.join(paths.libraries, mavenPath(coords));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, zip.readFile(filePath)!);
    // Forge's own library entry has no download URL; everything else comes from Forge/Mojang mavens.
    for (const lib of info.libraries) {
      if (lib.name === coords) continue;
      if (!lib.url && !lib.downloads) lib.url = "https://libraries.minecraft.net/";
      if (lib.url === "http://files.minecraftforge.net/maven/") lib.url = "https://maven.minecraftforge.net/";
    }
    info.inheritsFrom ??= instance.mcVersion;
    return saveProfile(paths, info);
  }

  // Modern installers: run the installer's processors, then read the id it installed.
  const versionJson = JSON.parse(zip.readAsText("version.json")) as VersionJson;
  await runInstaller(paths, java, installer, hooks);
  if (!fs.existsSync(paths.versionJson(versionJson.id))) {
    throw new Error(`Installer finished but ${versionJson.id} was not created`);
  }
  return versionJson.id;
}

/** Installs the instance's mod loader and returns the version id to launch. */
export async function installLoader(paths: Paths, instance: Instance, java: string, hooks: Hooks): Promise<string> {
  const mc = encodeURIComponent(instance.mcVersion);
  switch (instance.loader) {
    case "vanilla":
      return instance.mcVersion;
    case "fabric": {
      const v = encodeURIComponent(await pickVersion(instance));
      return saveProfile(paths, await fetchJson(`${FABRIC_META}/versions/loader/${mc}/${v}/profile/json`));
    }
    case "quilt": {
      const v = encodeURIComponent(await pickVersion(instance));
      return saveProfile(paths, await fetchJson(`${QUILT_META}/versions/loader/${mc}/${v}/profile/json`));
    }
    case "forge":
    case "neoforge":
      return installForgeLike(paths, instance, java, hooks);
  }
}
