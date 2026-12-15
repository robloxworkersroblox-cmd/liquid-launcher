import { spawn, ChildProcess } from "child_process";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Paths } from "./paths";
import { Instance, Settings } from "./instances";
import { installVersion, ProgressFn } from "./installer";
import { ensureJava } from "./java";
import { Features, rulesAllow } from "./rules";
import { Argument, resolveVersion } from "./versions";
import { installLoader } from "../loaders";

export interface Account {
  username: string;
  uuid: string;
  accessToken: string;
  userType: "msa" | "legacy";
  xuid?: string;
  clientId?: string;
}

/**
 * Offline-mode profile: single-player only. Online servers and Realms need a
 * Microsoft account that owns Minecraft (see auth.ts).
 */
export function offlineAccount(username: string): Account {
  const hash = crypto.createHash("md5").update(`OfflinePlayer:${username}`).digest();
  hash[6] = (hash[6] & 0x0f) | 0x30; // UUID v3
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.toString("hex");
  const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return { username, uuid, accessToken: "0", userType: "legacy" };
}

function expand(args: Argument[] | undefined, features: Features): string[] {
  const out: string[] = [];
  for (const arg of args ?? []) {
    if (typeof arg === "string") out.push(arg);
    else if (rulesAllow(arg.rules, features)) out.push(...(Array.isArray(arg.value) ? arg.value : [arg.value]));
  }
  return out;
}

function substitute(arg: string, vars: Record<string, string>): string {
  return arg.replace(/\$\{([a-zA-Z_]+)\}/g, (m, key) => (key in vars ? vars[key] : m));
}

/** Splits a user-entered JVM args string, honouring double quotes. */
function splitArgs(s: string): string[] {
  return (s.match(/"[^"]*"|\S+/g) ?? []).map((a) => a.replace(/^"|"$/g, ""));
}

export interface LaunchHooks {
  progress: ProgressFn;
  log: (line: string) => void;
}

export async function launchInstance(
  paths: Paths,
  instance: Instance,
  settings: Settings,
  account: Account,
  hooks: LaunchHooks,
  saveInstance: (inst: Instance) => void,
  join?: { host: string; port: number },
): Promise<ChildProcess> {
  const gameDir = paths.instanceGameDir(instance.id);
  fs.mkdirSync(gameDir, { recursive: true });

  // 1. Vanilla base version (needed by loaders too).
  hooks.progress("Resolving version", 0, 1);
  const base = await resolveVersion(paths, instance.mcVersion);
  const javaForBase = instance.javaPath || settings.javaPath || (await ensureJava(paths, base, (d, t) => hooks.progress("Installing Java", d, t)));

  // 2. Mod loader profile, installed once per instance/loader version.
  let versionId = instance.versionId;
  if (!versionId || !fs.existsSync(paths.versionJson(versionId))) {
    if (instance.loader === "vanilla") {
      versionId = instance.mcVersion;
    } else {
      await installVersion(paths, base, gameDir, hooks.progress); // Forge's installer needs vanilla on disk
      versionId = await installLoader(paths, instance, javaForBase, hooks);
    }
    instance.versionId = versionId;
    saveInstance(instance);
  }

  // 3. Everything the final (merged) version needs.
  const version = await resolveVersion(paths, versionId);
  const java =
    instance.javaPath || settings.javaPath || (await ensureJava(paths, version, (d, t) => hooks.progress("Installing Java", d, t)));
  const install = await installVersion(paths, version, gameDir, hooks.progress);

  // 4. Build the command line.
  const features: Features = {
    has_custom_resolution: !!(instance.width && instance.height),
    is_quick_play_multiplayer: !!join, // 1.20+: join a server straight from launch
  };
  const classpath = [...install.libraries.classpath, install.clientJar].join(path.delimiter);
  const vars: Record<string, string> = {
    auth_player_name: account.username,
    quickPlayMultiplayer: join ? `${join.host}:${join.port}` : "",
    auth_uuid: account.uuid.replace(/-/g, ""),
    auth_access_token: account.accessToken,
    auth_session: account.accessToken,
    auth_xuid: account.xuid ?? "0",
    clientid: account.clientId || "0",
    user_type: account.userType,
    user_properties: "{}",
    version_name: version.id,
    version_type: version.type ?? "release",
    game_directory: gameDir,
    assets_root: paths.assets,
    game_assets: install.gameAssets,
    assets_index_name: version.assetIndex?.id ?? version.assets ?? "legacy",
    natives_directory: install.nativesDir,
    library_directory: paths.libraries,
    classpath_separator: path.delimiter,
    classpath,
    launcher_name: "LiquidLauncher",
    launcher_version: "0.10.0",
    resolution_width: String(instance.width ?? 854),
    resolution_height: String(instance.height ?? 480),
  };

  let jvm: string[];
  let game: string[];
  if (version.arguments?.game?.length) {
    jvm = expand(version.arguments.jvm, features);
    game = expand(version.arguments.game, features);
  } else {
    // Pre-1.13 format. A loader profile on top may still add JVM args of its own.
    jvm = ["-Djava.library.path=${natives_directory}", ...expand(version.arguments?.jvm, features), "-cp", "${classpath}"];
    game = (version.minecraftArguments ?? "").split(" ").filter(Boolean);
    if (features.has_custom_resolution) game.push("--width", "${resolution_width}", "--height", "${resolution_height}");
  }
  // Versions without quick play (before 1.20) take the older --server/--port arguments.
  if (join && !game.includes("--quickPlayMultiplayer")) {
    game.push("--server", join.host, "--port", String(join.port));
  }

  const memory = instance.memoryMb ?? settings.memoryMb;
  const args = [
    `-Xmx${memory}M`,
    `-Xms${Math.min(memory, 512)}M`,
    ...splitArgs(settings.jvmArgs),
    ...splitArgs(instance.jvmArgs ?? ""),
    ...jvm.map((a) => substitute(a, vars)),
    ...(install.loggingArg ? [install.loggingArg] : []),
    version.mainClass,
    ...game.map((a) => substitute(a, vars)),
  ];

  hooks.log(`Launching ${version.id} with ${java}`);
  hooks.progress("Starting game", 1, 1);
  const child = spawn(java, args, { cwd: gameDir, detached: false });
  child.stdout?.on("data", (b: Buffer) => b.toString().split(/\r?\n/).filter(Boolean).forEach(hooks.log));
  child.stderr?.on("data", (b: Buffer) => b.toString().split(/\r?\n/).filter(Boolean).forEach(hooks.log));

  instance.lastPlayed = new Date().toISOString();
  saveInstance(instance);
  return child;
}
