import fs from "fs";
import path from "path";
import crypto from "crypto";
import { Paths } from "./paths";

export type LoaderType = "vanilla" | "fabric" | "quilt" | "forge" | "neoforge";

export interface Instance {
  id: string;
  name: string;
  mcVersion: string;
  loader: LoaderType;
  loaderVersion?: string;
  /** Version id to launch once the loader is installed (e.g. "fabric-loader-0.16.9-1.21.4"). */
  versionId?: string;
  memoryMb?: number;
  javaPath?: string;
  jvmArgs?: string;
  width?: number;
  height?: number;
  created: string;
  lastPlayed?: string;
  /** Emoji shown next to the name in the sidebar. */
  icon?: string;
  /** Update mods to their newest working version before each launch. */
  autoUpdate?: boolean;
  /** Zip every world before each launch (newest 5 kept). */
  autoBackup?: boolean;
  /** Total time played, in milliseconds. */
  playTimeMs?: number;
  /** Set when the instance was created from a modpack. */
  modpack?: { projectId?: string; versionId?: string; name: string; iconUrl?: string | null };
}

export type InstanceInput = Pick<Instance, "name" | "mcVersion" | "loader" | "loaderVersion"> &
  Partial<Pick<Instance, "memoryMb" | "javaPath" | "jvmArgs" | "width" | "height" | "icon" | "autoUpdate">>;

export interface Settings {
  username: string;
  memoryMb: number;
  javaPath: string;
  jvmArgs: string;
  showSnapshots: boolean;
  closeOnLaunch: boolean;
  /** Last launcher version whose "What's new" the user has seen. */
  lastSeenVersion?: string;
  /** Show what you're playing on your Discord profile. */
  discordPresence: boolean;
  /** "offline", or the UUID of a signed-in Microsoft account. */
  activeAccount: string;
  /** Client ID of the user's own Azure app registration, approved for the Minecraft API. */
  msClientId: string;
  /** "system" follows Windows; otherwise a language code such as "en" or "ru". */
  language: string;
  /** Accent colour: green, blue, purple, pink or orange. */
  theme?: string;
  /** Background light: "lively", "calm" or "still". */
  background?: string;
  /** Starred catalog projects (ids and names only). */
  favourites?: { projectId: string; title: string; iconUrl?: string | null; type: string }[];
  /** Saved offline nicknames to switch between. */
  nicknames?: string[];
  /** "dark" (default) or "light". */
  mode?: string;
  /** Interface size in percent (80–130). */
  uiScale?: number;
  /** Arm shape of the player's skin, for the skin preview. */
  skinSlim?: boolean;
}

const DEFAULT_SETTINGS: Settings = {
  username: "Player",
  memoryMb: 4096,
  javaPath: "",
  jvmArgs: "",
  showSnapshots: false,
  closeOnLaunch: false,
  activeAccount: "offline",
  msClientId: "",
  language: "system",
  discordPresence: true,
};

export class Store {
  constructor(private paths: Paths) {}

  getSettings(): Settings {
    try {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(this.paths.settingsFile, "utf8")) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  saveSettings(patch: Partial<Settings>): Settings {
    const next = { ...this.getSettings(), ...patch };
    fs.writeFileSync(this.paths.settingsFile, JSON.stringify(next, null, 2));
    return next;
  }

  private file(id: string) {
    return path.join(this.paths.instanceDir(id), "instance.json");
  }

  list(): Instance[] {
    if (!fs.existsSync(this.paths.instances)) return [];
    const out: Instance[] = [];
    for (const dir of fs.readdirSync(this.paths.instances)) {
      try {
        out.push(JSON.parse(fs.readFileSync(this.file(dir), "utf8")));
      } catch {
        /* not an instance folder */
      }
    }
    return out.sort((a, b) => (b.lastPlayed ?? b.created).localeCompare(a.lastPlayed ?? a.created));
  }

  get(id: string): Instance {
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error("Invalid instance id");
    return JSON.parse(fs.readFileSync(this.file(id), "utf8"));
  }

  create(input: InstanceInput): Instance {
    const slug = input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "instance";
    const id = `${slug}-${crypto.randomBytes(3).toString("hex")}`;
    const inst: Instance = { ...input, id, created: new Date().toISOString() };
    fs.mkdirSync(this.paths.instanceGameDir(id), { recursive: true });
    this.write(inst);
    return inst;
  }

  update(id: string, patch: Partial<Instance>): Instance {
    const current = this.get(id);
    const next: Instance = { ...current, ...patch, id };
    // Changing game or loader version means the installed loader profile no longer applies.
    if (
      patch.mcVersion !== undefined && patch.mcVersion !== current.mcVersion ||
      patch.loader !== undefined && patch.loader !== current.loader ||
      patch.loaderVersion !== undefined && patch.loaderVersion !== current.loaderVersion
    ) {
      delete next.versionId;
    }
    this.write(next);
    return next;
  }

  delete(id: string) {
    this.get(id); // validates id and existence
    fs.rmSync(this.paths.instanceDir(id), { recursive: true, force: true });
  }

  write(inst: Instance) {
    fs.writeFileSync(this.file(inst.id), JSON.stringify(inst, null, 2));
  }
}
