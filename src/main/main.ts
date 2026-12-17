import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, screen, shell } from "electron";
import os from "os";
import path from "path";
import fs from "fs";
import { ChildProcess } from "child_process";
import { Paths } from "./core/paths";
import { Instance, InstanceInput, LoaderType, Settings, Store } from "./core/instances";
import { getManifest } from "./core/versions";
import { setVerifyCache } from "./core/http";
import { launchInstance, offlineAccount } from "./core/launch";
import { listLoaderVersions } from "./loaders";
import { CONTENT_TYPES, contentDirName, ContentManager, ContentType, projectDetails, SearchParams } from "./modrinth";
import { ModpackInstaller, searchModpacks } from "./modpacks";
import { AccountStore } from "./auth";
import { checkForUpdates, checkNow, initUpdates } from "./updates";
import { DISCORD_CLIENT_ID, MS_CLIENT_ID } from "./config";
import { DiscordPresence } from "./discord";
import { pingServer, resolveAddress, SavedServer, ServerStore } from "./servers";
import { ModChecker } from "./modcheck";
import { inspectFile } from "./modfiles";
import { filesFromArgs, registerFileTypes } from "./filetypes";
import { Booster } from "./boost";
import { Media } from "./media";
import { analyzeCrash, CrashFix } from "./crash";
import { exportInstance } from "./share";
import { installPvpPack, pvpPacks } from "./pvp";
import { Worlds } from "./worlds";
import { LanWatcher } from "./lan";
import { DownloadWatcher } from "./downloads";
import { PackResult } from "./modpacks";

const paths = new Paths(path.join(app.getPath("appData"), ".blocklauncher")); // folder name kept so existing instances and worlds stay
paths.ensure();
setVerifyCache(path.join(paths.cache, "verified.json")); // Launch faster: skip re-hashing unchanged game files
const store = new Store(paths);
const content = new ContentManager(paths);
const modpacks = new ModpackInstaller(paths, store, content);
const servers = new ServerStore(paths);
const checker = new ModChecker(content);
const booster = new Booster(store, content);
const media = new Media(paths, store);
const worlds = new Worlds(paths);
const lan = new LanWatcher();
const watcher = new DownloadWatcher(app.getPath("downloads"), content, (instanceId, name, left) =>
  send("manual:found", { instanceId, name, left }),
);
/** Blocked CurseForge files: show the "download these" window and watch Downloads for them. */
function needManual(r: PackResult) {
  if (!r.manual.length) return;
  watcher.add(r.instance, r.manual);
  send("manual:list", { instanceId: r.instance.id, instance: r.instance.name, items: r.manual.map((m) => ({ name: m.name, url: m.url, fileName: m.fileName })) });
}
const discord = new DiscordPresence(DISCORD_CLIENT_ID);
/** What each running game is, for Discord ("Minecraft 1.21.4 · Fabric", "On play.example.net"). */
const playing = new Map<string, { details: string; state?: string; startedAt: number }>();

function updateDiscord() {
  const latest = [...playing.values()].sort((a, b) => b.startedAt - a.startedAt)[0];
  discord.set(store.getSettings().discordPresence && latest ? latest : null).catch(() => {});
}
const accounts = new AccountStore(paths);
initUpdates();
let updateChecked = false;
const running = new Map<string, ChildProcess>();
let win: BrowserWindow | null = null;

function send(channel: string, payload: unknown) {
  win?.webContents.send(channel, payload);
}

/** Windows 11 22H2+ can blur the desktop behind the window (acrylic). */
function supportsAcrylic(): boolean {
  if (process.platform !== "win32") return false;
  const build = Number(os.release().split(".")[2] ?? 0);
  return build >= 22621;
}

function createWindow() {
  const acrylic = supportsAcrylic();
  nativeTheme.themeSource = "dark"; // dark title bar to match the UI
  // Opens maximized (fills the screen above the taskbar, title bar kept), like the Claude app.
  // If the player last un-maximized it, it comes back at that size and place instead.
  const saved = readWindowState();
  const area = screen.getPrimaryDisplay().workAreaSize;
  const onScreen = saved?.bounds && screen.getAllDisplays().some((d) => {
    const b = saved.bounds!;
    return b.x < d.workArea.x + d.workArea.width && b.x + b.width > d.workArea.x && b.y < d.workArea.y + d.workArea.height && b.y + b.height > d.workArea.y;
  });
  win = new BrowserWindow({
    ...(onScreen && saved?.bounds ? saved.bounds : { width: Math.max(1000, Math.round(area.width * 0.85)), height: Math.max(640, Math.round(area.height * 0.85)), center: true }),
    show: false,
    // Our own title bar (dark glass, or light in light mode) with Windows' normal buttons on it,
    // instead of the system one that turns white when the window is maximized.
    titleBarStyle: "hidden",
    titleBarOverlay: titleBarColors(store.getSettings().mode === "light"),
    minWidth: 860,
    minHeight: 560,
    backgroundColor: acrylic ? "#00000000" : "#10131a",
    ...(acrylic ? { backgroundMaterial: "acrylic" as const } : {}),
    title: "Liquid Launcher",
    icon: path.join(__dirname, "..", "..", "build", "icon.png"),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, "..", "renderer", "index.html"), { query: acrylic ? { acrylic: "1" } : {} });
  win.webContents.once("did-finish-load", () => {
    if (win && !updateChecked) {
      updateChecked = true;
      checkForUpdates(win.webContents);
    }
  });
  // Show once the page has painted, so it doesn't flash. If that signal never comes (it can
  // be skipped when the app restarts itself after an update), show it anyway after 3 seconds.
  let shown = false;
  const reveal = () => {
    if (!win || shown) return;
    shown = true;
    if (saved?.maximized !== false) win.maximize();
    win.show();
  };
  win.once("ready-to-show", reveal);
  win.webContents.once("did-finish-load", () => setTimeout(reveal, 300));
  setTimeout(reveal, 3000);
  // Remember size, place and maximized state for next time.
  const remember = () => {
    if (!win || win.isMinimized() || win.isFullScreen()) return;
    writeWindowState({ maximized: win.isMaximized(), bounds: win.isMaximized() ? readWindowState()?.bounds : win.getBounds() });
  };
  win.on("resize", remember);
  win.on("move", remember);
  win.on("maximize", remember);
  win.on("unmaximize", remember);
  win.on("close", remember);
  win.on("closed", () => (win = null));
}

const TITLE_BAR_HEIGHT = 36;
function titleBarColors(light: boolean) {
  return light
    ? { color: "#eef1f8", symbolColor: "#1b1f29", height: TITLE_BAR_HEIGHT }
    : { color: "#0f131c", symbolColor: "#e8ecf5", height: TITLE_BAR_HEIGHT };
}

interface WindowState { maximized: boolean; bounds?: { x: number; y: number; width: number; height: number } }
const windowStateFile = () => path.join(paths.root, "window.json");
function readWindowState(): WindowState | null {
  try {
    return JSON.parse(fs.readFileSync(windowStateFile(), "utf8")) as WindowState;
  } catch {
    return null;
  }
}
let stateTimer: NodeJS.Timeout | null = null;
function writeWindowState(state: WindowState) {
  if (stateTimer) clearTimeout(stateTimer);
  stateTimer = setTimeout(() => {
    try {
      fs.writeFileSync(windowStateFile(), JSON.stringify(state));
    } catch {
      /* not important */
    }
  }, 300);
}

ipcMain.handle("versions:list", async (_e, includeSnapshots: boolean) => {
  const manifest = await getManifest(paths);
  return manifest.versions
    .filter((v) => v.type === "release" || (includeSnapshots && v.type === "snapshot"))
    .map((v) => ({ id: v.id, type: v.type }));
});

ipcMain.handle("loaders:versions", (_e, loader: LoaderType, mc: string) => listLoaderVersions(loader, mc));

ipcMain.handle("instances:list", () => store.list().map((i) => ({ ...i, running: running.has(i.id) })));
ipcMain.handle("instances:create", (_e, input: InstanceInput) => store.create(input));
ipcMain.handle("instances:update", (_e, id: string, patch: Partial<Instance>) => store.update(id, patch));
ipcMain.handle("instances:delete", (_e, id: string) => {
  if (running.has(id)) throw new Error("Close the game before deleting this instance");
  store.delete(id);
});
// Repair: forget the installed game/loader version so the next Play downloads it again
// (libraries and assets are hash-checked on every launch anyway).
ipcMain.handle("instances:repair", (_e, id: string) => {
  if (running.has(id)) throw new Error("Close the game first");
  const inst = store.get(id);
  for (const v of new Set([inst.versionId, inst.mcVersion].filter(Boolean) as string[])) {
    const dir = paths.versionDir(v);
    if (path.dirname(dir) === paths.versions) fs.rmSync(dir, { recursive: true, force: true });
  }
  store.update(id, { versionId: undefined });
});
ipcMain.handle("instances:openFolder", (_e, id: string, sub?: string) => {
  store.get(id); // validate
  const sub_ = CONTENT_TYPES.map(contentDirName).find((d) => d === sub); // "mods" | "resourcepacks" | "shaderpacks"
  const dir = sub_ ? path.join(paths.instanceGameDir(id), sub_) : paths.instanceGameDir(id);
  fs.mkdirSync(dir, { recursive: true });
  return shell.openPath(dir);
});

const contentLog = (id: string) => (line: string) => send("game:log", { id, line: `[content] ${line}` });
function contentType(t: unknown): ContentType {
  if (!CONTENT_TYPES.includes(t as ContentType)) throw new Error("Unknown content type");
  return t as ContentType;
}
ipcMain.handle("content:search", (_e, id: string, type: string, params: SearchParams) => content.search(store.get(id), contentType(type), params));
ipcMain.handle("content:list", (_e, id: string, type: string) => content.listLive(store.get(id), contentType(type)));
ipcMain.handle("content:installedProjects", (_e, id: string, type: string) => content.installedProjects(store.get(id), contentType(type)));
ipcMain.handle("content:install", (_e, id: string, type: string, projectId: string) =>
  content.install(store.get(id), contentType(type), projectId, contentLog(id)),
);
ipcMain.handle("content:setEnabled", (_e, id: string, type: string, file: string, on: boolean) =>
  content.setEnabled(store.get(id), contentType(type), file, on),
);
ipcMain.handle("content:remove", (_e, id: string, type: string, file: string) => content.remove(store.get(id), contentType(type), file));
ipcMain.handle("content:checkUpdates", (_e, id: string, type: string) => content.checkUpdates(store.get(id), contentType(type)));
ipcMain.handle("content:update", (_e, id: string, type: string, file: string) =>
  content.update(store.get(id), contentType(type), file, contentLog(id)),
);
ipcMain.handle("content:shaderLoader", (_e, id: string) => content.shaderLoader(store.get(id)));

// Modpacks become new instances. Progress goes to the Modpacks window.
const packProgress = (stage: string, done: number, total: number) => send("modpack:progress", { stage, done, total });
ipcMain.handle("modpacks:search", (_e, params: SearchParams) => searchModpacks(params));
ipcMain.handle("modpacks:install", (_e, projectId: string) => modpacks.installFromProject(projectId, packProgress));
ipcMain.handle("modpacks:import", async () => {
  const opts: Electron.OpenDialogOptions = { properties: ["openFile"], filters: [{ name: "Modpack", extensions: ["mrpack", "zip"] }] };
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  if (res.canceled || !res.filePaths[0]) return null;
  const file = res.filePaths[0];
  if (inspectFile(file).kind === "cfmodpack") {
    const r = await modpacks.installCurseForgeFile(file, packProgress);
    needManual(r);
    return r.instance;
  }
  return modpacks.installFromFile(file, {}, packProgress);
});

// ---------- Files opened with the launcher ("Open with", double-click) ----------

// ---------- Invite links: liquidlauncher://join/host:port ----------
// Only the installed/portable app registers itself (a dev run must not take over the link).
if (app.isPackaged && !process.env.LIQUID_NO_FILETYPES) app.setAsDefaultProtocolClient("liquidlauncher", process.env.PORTABLE_EXECUTABLE_FILE || process.execPath);
let pendingInvite: string | null = null;
function queueInvite(argv: string[]) {
  const link = argv.find((a) => a.toLowerCase().startsWith("liquidlauncher://"));
  const m = link?.match(/^liquidlauncher:\/\/join\/([A-Za-z0-9.-]{1,253})(?::(\d{1,5}))?\/?$/i);
  if (!m) return;
  pendingInvite = m[2] ? `${m[1]}:${m[2]}` : m[1];
  if (win && !win.webContents.isLoading()) send("invite", null);
}
ipcMain.handle("invite:take", () => {
  const v = pendingInvite;
  pendingInvite = null;
  return v;
});

/** Files waiting for the window to ask "which instance?". */
const openedFiles: string[] = [];
/** Only files the user opened with the launcher can be inspected or installed. */
const allowedFiles = new Set<string>();
function allowed(file: unknown): string {
  if (typeof file !== "string" || !allowedFiles.has(file)) throw new Error("Unknown file");
  return file;
}
function queueFiles(argv: string[]) {
  const files = filesFromArgs(argv, (p) => fs.existsSync(p)).map((f) => path.resolve(f));
  if (!files.length) return false;
  files.forEach((f) => allowedFiles.add(f));
  openedFiles.push(...files);
  if (win && !win.webContents.isLoading()) send("files:opened", null);
  return true;
}
ipcMain.handle("files:take", () => openedFiles.splice(0));
ipcMain.handle("files:inspect", (_e, file: string) => {
  const info = inspectFile(allowed(file));
  return {
    name: info.name,
    kind: info.kind,
    mod: info.mod ? { name: info.mod.name, version: info.mod.version, loaders: info.mod.loaders, mc: info.mod.mc ?? null } : null,
    fits: Object.fromEntries(store.list().map((i) => [i.id, checker.fitFor(info, i)])),
  };
});
ipcMain.handle("files:install", async (_e, file: string, id: string | null) => {
  const info = inspectFile(allowed(file));
  if (info.kind === "modpack") return { instance: await modpacks.installFromFile(info.path, {}, packProgress) };
  if (info.kind === "cfmodpack") {
    const r = await modpacks.installCurseForgeFile(info.path, packProgress);
    needManual(r);
    return { instance: r.instance, manual: r.manual.length };
  }
  if (!id) throw new Error("Pick an instance");
  return checker.installFile(info.path, store.get(id));
});

// Screenshots gallery and skin.
ipcMain.handle("shots:list", () => media.listShots());
ipcMain.handle("shots:view", (_e, id: string, file: string) => media.viewShot(id, file));
ipcMain.handle("shots:copy", (_e, id: string, file: string) => media.copyShot(id, file));
ipcMain.handle("shots:show", (_e, id: string, file: string) => media.showShot(id, file));
ipcMain.handle("shots:delete", (_e, id: string, file: string) => media.deleteShot(id, file));
ipcMain.handle("skin:get", () => media.skin());
ipcMain.handle("skin:pick", async () => {
  const opts: Electron.OpenDialogOptions = { properties: ["openFile"], filters: [{ name: "Skin", extensions: ["png"] }] };
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  if (res.canceled || !res.filePaths[0]) return null;
  return media.saveSkin(fs.readFileSync(res.filePaths[0]));
});
ipcMain.handle("skin:player", (_e, name: string) => media.skinFromPlayer(String(name)));

// Performance boost: FPS mods that fit + memory picked for this PC.
ipcMain.handle("boost:plan", (_e, id: string) => booster.plan(store.get(id)));
ipcMain.handle("boost:apply", (_e, id: string) => booster.apply(store.get(id), contentLog(id)));

// The pre-launch check: wrong loader, wrong Minecraft version, missing required mods.
ipcMain.handle("mods:check", (_e, id: string) => checker.check(store.get(id)));
ipcMain.handle("mods:fix", async (_e, id: string) => {
  const instance = store.get(id);
  return checker.fix(instance, await checker.check(instance), contentLog(id)); // fresh check: don't trust a stale list
});

/** The built-in client ID wins; the settings field is only a developer override when running from source. */
function msClientId(): string {
  if (MS_CLIENT_ID) return MS_CLIENT_ID;
  return app.isPackaged ? "" : store.getSettings().msClientId.trim();
}

const REPO_URL = "https://github.com/robloxworkersroblox-cmd/liquid-launcher";

ipcMain.handle("app:info", () => ({
  version: app.getVersion(),
  totalMemMb: Math.floor(os.totalmem() / 1024 / 1024),
  systemLocale: app.getLocale(),
  packaged: app.isPackaged,
}));
ipcMain.handle("app:pickJava", async () => {
  const opts: Electron.OpenDialogOptions = {
    title: "Java",
    properties: ["openFile"],
    filters: process.platform === "win32" ? [{ name: "Java", extensions: ["exe"] }] : [],
  };
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  return res.canceled ? null : res.filePaths[0];
});
ipcMain.handle("app:openDataFolder", () => shell.openPath(paths.root));
ipcMain.handle("app:openRepo", () => shell.openExternal(REPO_URL));
// Only CurseForge pages (for mods whose authors block downloads in other launchers).
ipcMain.handle("app:openCurseForge", (_e, url: string) => {
  if (typeof url === "string" && url.startsWith("https://www.curseforge.com/")) return shell.openExternal(url);
});
// Links the UI may open: the official sites only.
ipcMain.handle("app:openLink", (_e, url: string) => {
  if (typeof url === "string" && /^https:\/\/(www\.)?(minecraft\.net|modrinth\.com|curseforge\.com)\//.test(url)) return shell.openExternal(url);
});
ipcMain.handle("content:details", (_e, projectId: string, type: string) => projectDetails(String(projectId), contentType(type)));

// Minecraft news for the Home page, straight from Mojang's launcher feed.
const NEWS_HOST = "https://launchercontent.mojang.com";
ipcMain.handle("news:list", async () => {
  const res = await fetch(`${NEWS_HOST}/v2/news.json`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`News unavailable (${res.status})`);
  const data = (await res.json()) as {
    entries: { title: string; text: string; date: string; category?: string; newsType?: string[]; readMoreLink?: string; newsPageImage?: { url: string }; playPageImage?: { url: string } }[];
  };
  const java = data.entries.filter((e) => /java/i.test(e.category ?? "") || (e.newsType ?? []).some((n) => /java/i.test(n)));
  return (java.length >= 4 ? java : data.entries).slice(0, 8).map((e) => ({
    title: e.title.trim(),
    text: e.text,
    date: e.date,
    image: e.newsPageImage?.url || e.playPageImage?.url ? `${NEWS_HOST}${e.newsPageImage?.url || e.playPageImage?.url}` : null,
    link: e.readMoreLink ?? null,
  }));
});

ipcMain.handle("update:check", () => (win ? checkNow(win.webContents) : "error"));

ipcMain.handle("app:msSignIn", () => ({
  available: !!msClientId(),
  builtIn: !!MS_CLIENT_ID,
  developer: !app.isPackaged,
}));
ipcMain.handle("accounts:list", () => accounts.list());
ipcMain.handle("accounts:signIn", async () => {
  let account;
  try {
    account = await accounts.signIn(win, msClientId());
  } finally {
    // The sign-in window was modal; hand keyboard focus back to the launcher page.
    win?.focus();
    win?.webContents.focus();
  }
  store.saveSettings({ activeAccount: account.uuid });
  return account;
});
ipcMain.handle("accounts:remove", (_e, uuid: string) => {
  accounts.remove(uuid);
  if (store.getSettings().activeAccount === uuid) store.saveSettings({ activeAccount: "offline" });
});

ipcMain.handle("settings:get", () => store.getSettings());
ipcMain.handle("settings:set", (_e, patch: Partial<Settings>) => {
  const next = store.saveSettings(patch);
  if ("mode" in patch && win) {
    try {
      win.setTitleBarOverlay(titleBarColors(next.mode === "light"));
    } catch {
      /* older Windows: keeps the default */
    }
  }
  if ("discordPresence" in patch) updateDiscord();
  return next;
});

ipcMain.handle("discord:available", () => discord.available);
ipcMain.handle("servers:list", () => servers.list());
ipcMain.handle("servers:save", (_e, server: SavedServer) => servers.save(server));
ipcMain.handle("servers:remove", (_e, id: string) => servers.remove(id));
ipcMain.handle("servers:ping", (_e, address: string) => pingServer(String(address)));

// Share: save the instance as a .mrpack a friend can open with Liquid Launcher (or any Modrinth launcher).
ipcMain.handle("instances:share", async (_e, id: string) => {
  const inst = store.get(id);
  const safeName = inst.name.replace(/[<>:"/\\|?*]+/g, "").trim() || "instance";
  const opts: Electron.SaveDialogOptions = {
    defaultPath: path.join(app.getPath("downloads"), `${safeName}.mrpack`),
    filters: [{ name: "Modpack", extensions: ["mrpack"] }],
  };
  const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
  if (res.canceled || !res.filePath) return null;
  const r = await exportInstance(paths, content, inst, res.filePath);
  shell.showItemInFolder(res.filePath);
  return { path: res.filePath, ...r };
});

// ---------- Crash helper ----------
const killed = new Set<string>(); // games the player stopped on purpose

async function explainCrash(id: string, log: string, since: number) {
  const inst = store.get(id);
  let text = log;
  // The newest crash report written during this game, if any.
  const dir = path.join(paths.instanceGameDir(id), "crash-reports");
  try {
    const reports = fs.readdirSync(dir).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).mtimeMs >= since - 5000);
    reports.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    if (reports[0]) text = `${fs.readFileSync(reports[0], "utf8").slice(0, 60000)}\n${log}`;
  } catch {
    /* no crash report */
  }
  const settings = store.getSettings();
  return analyzeCrash(text, {
    memoryMb: inst.memoryMb ?? settings.memoryMb,
    totalMb: Math.floor(os.totalmem() / 1024 / 1024),
    modded: inst.loader !== "vanilla",
    mods: inst.loader === "vanilla" ? [] : await checker.modsInfo(inst),
  });
}

ipcMain.handle("crash:fix", (_e, id: string, fix: CrashFix) => {
  const inst = store.get(id);
  if (fix.kind === "memory" || fix.kind === "lessMemory") store.update(id, { memoryMb: Math.max(1024, Math.min(Number(fix.mb) || 4096, 32768)) });
  if (fix.kind === "java") {
    store.update(id, { javaPath: undefined });
    if (store.getSettings().javaPath) store.saveSettings({ javaPath: "" });
  }
  if (fix.kind === "disable") content.setEnabled(inst, "mod", String(fix.file), false);
});

// ---------- Safe mode: play once with every mod off ----------
// Mods are moved into mods/.safe-mode (loaders don't look in sub-folders) and put back when the game closes.
const SAFE_DIR = ".safe-mode";
function safeModeOn(id: string): number {
  const dir = path.join(paths.instanceGameDir(id), "mods");
  if (!fs.existsSync(dir)) return 0;
  const hold = path.join(dir, SAFE_DIR);
  fs.mkdirSync(hold, { recursive: true });
  let n = 0;
  for (const f of fs.readdirSync(dir)) {
    if (!/\.jar$/i.test(f)) continue;
    fs.renameSync(path.join(dir, f), path.join(hold, f));
    n++;
  }
  return n;
}
function safeModeOff(id: string) {
  const dir = path.join(paths.instanceGameDir(id), "mods");
  const hold = path.join(dir, SAFE_DIR);
  if (!fs.existsSync(hold)) return;
  for (const f of fs.readdirSync(hold)) {
    const dest = path.join(dir, f);
    if (!fs.existsSync(dest)) fs.renameSync(path.join(hold, f), dest);
  }
  fs.rmSync(hold, { recursive: true, force: true });
}
// If the launcher was closed during a safe-mode game, put the mods back now.
for (const inst of store.list()) {
  try {
    safeModeOff(inst.id);
  } catch {
    /* ignore */
  }
}

// Copy an instance: same version, loader, mods and settings; worlds only if asked.
ipcMain.handle("instances:copy", (_e, id: string, withWorlds: boolean) => {
  const src = store.get(id);
  const copy = store.create({ name: `${src.name} (copy)`.slice(0, 48), mcVersion: src.mcVersion, loader: src.loader, loaderVersion: src.loaderVersion });
  const from = paths.instanceDir(src.id);
  const to = paths.instanceDir(copy.id);
  fs.cpSync(from, to, {
    recursive: true,
    force: true,
    filter: (p) => {
      const rel = path.relative(from, p).toLowerCase().split(path.sep);
      if (rel.length === 1 && rel[0] === "instance.json") return false; // the copy keeps its own
      if (!withWorlds && rel[0] === "minecraft" && rel[1] === "saves") return false;
      return true;
    },
  });
  // Write the copy's own settings last, whatever was copied over them.
  const result: Instance = {
    ...copy,
    versionId: src.versionId, memoryMb: src.memoryMb, javaPath: src.javaPath, jvmArgs: src.jvmArgs,
    width: src.width, height: src.height, autoUpdate: src.autoUpdate, modpack: src.modpack,
  };
  store.write(result);
  return result;
});

// ---------- PvP packs, worlds, maps, LAN, mod profiles, profile stats ----------
ipcMain.handle("pvp:packs", (_e, id: string) => pvpPacks(store.get(id), content));
ipcMain.handle("pvp:install", (_e, id: string, pack: string) => installPvpPack(store.get(id), content, String(pack), contentLog(id)));
ipcMain.handle("worlds:list", (_e, id: string) => worlds.list(store.get(id)));
ipcMain.handle("worlds:backups", (_e, id: string, w: string) => worlds.backups(store.get(id), String(w)));
ipcMain.handle("worlds:backup", (_e, id: string, w: string) => worlds.backup(store.get(id), String(w)));
ipcMain.handle("worlds:restore", (_e, id: string, w: string, f: string) => {
  if (running.has(id)) throw new Error("Close the game first");
  return worlds.restore(store.get(id), String(w), String(f));
});
ipcMain.handle("worlds:deleteBackup", (_e, id: string, w: string, f: string) => worlds.deleteBackup(store.get(id), String(w), String(f)));
ipcMain.handle("worlds:openBackups", (_e, id: string, w: string) => shell.openPath(worlds.openBackups(store.get(id), String(w))));
ipcMain.handle("worlds:openSaves", (_e, id: string) => {
  const dir = path.join(paths.instanceGameDir(store.get(id).id), "saves");
  fs.mkdirSync(dir, { recursive: true });
  return shell.openPath(dir);
});
ipcMain.handle("maps:search", (_e, q: string) => worlds.searchMaps(String(q ?? "")));
ipcMain.handle("maps:install", async (_e, id: string, modId: number) => {
  const r = await worlds.installMap(store.get(id), Number(modId));
  if (r.manual) shell.openExternal(r.manual);
  return r;
});
ipcMain.handle("lan:list", () => lan.list());
ipcMain.handle("app:copyText", (_e, text: string) => clipboard.writeText(String(text).slice(0, 2000)));

// Mod profiles: named sets of enabled mods, per instance.
const profilesFile = (id: string) => path.join(paths.instanceDir(id), "profiles.json");
function readProfiles(id: string): Record<string, string[]> {
  try {
    return JSON.parse(fs.readFileSync(profilesFile(id), "utf8"));
  } catch {
    return {};
  }
}
ipcMain.handle("profiles:list", (_e, id: string) => readProfiles(store.get(id).id));
ipcMain.handle("profiles:save", (_e, id: string, name: string) => {
  const inst = store.get(id);
  const n = String(name).trim().slice(0, 40);
  if (!n) throw new Error("Give the profile a name");
  const all = readProfiles(inst.id);
  all[n] = content.list(inst, "mod").filter((m) => m.enabled).map((m) => m.filename);
  fs.writeFileSync(profilesFile(inst.id), JSON.stringify(all, null, 2));
  return all;
});
ipcMain.handle("profiles:apply", (_e, id: string, name: string) => {
  if (running.has(id)) throw new Error("Close the game first");
  const inst = store.get(id);
  const on = new Set(readProfiles(inst.id)[String(name)] ?? []);
  for (const m of content.list(inst, "mod")) if (m.enabled !== on.has(m.filename)) content.setEnabled(inst, "mod", m.filename, on.has(m.filename));
});
ipcMain.handle("profiles:delete", (_e, id: string, name: string) => {
  const inst = store.get(id);
  const all = readProfiles(inst.id);
  delete all[String(name)];
  fs.writeFileSync(profilesFile(inst.id), JSON.stringify(all, null, 2));
  return all;
});

// Profile page numbers.
ipcMain.handle("profile:stats", () => {
  const list = store.list();
  const count = (dir: string, re: RegExp) => {
    try {
      return fs.readdirSync(dir).filter((f) => re.test(f)).length;
    } catch {
      return 0;
    }
  };
  let mods = 0;
  let shots = 0;
  let worldsN = 0;
  for (const i of list) {
    const g = paths.instanceGameDir(i.id);
    mods += count(path.join(g, "mods"), /\.jar$/i);
    shots += count(path.join(g, "screenshots"), /\.(png|jpe?g)$/i);
    worldsN += count(path.join(g, "saves"), /^[^.]/);
  }
  const byVersion = new Map<string, number>();
  for (const i of list) byVersion.set(i.mcVersion, (byVersion.get(i.mcVersion) ?? 0) + (i.playTimeMs ?? 0) + 1);
  const top = [...list].sort((a, b) => (b.playTimeMs ?? 0) - (a.playTimeMs ?? 0))[0];
  return {
    playTimeMs: list.reduce((n, i) => n + (i.playTimeMs ?? 0), 0),
    instances: list.length,
    mods,
    screenshots: shots,
    worlds: worldsN,
    topInstance: top && top.playTimeMs ? { name: top.name, playTimeMs: top.playTimeMs } : null,
    topVersion: [...byVersion.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    since: list.map((i) => i.created).sort()[0] ?? null,
  };
});

ipcMain.handle("game:launch", async (_e, id: string, serverId?: string, safe?: boolean, address?: string) => {
  if (running.has(id)) throw new Error("This instance is already running");
  if (running.has(id)) throw new Error("This instance is already running");
  const instance = store.get(id);
  const settings = store.getSettings();
  const server = serverId ? servers.get(serverId) : undefined;
  const join = server ? await resolveAddress(server.address) : address ? await resolveAddress(String(address)) : undefined;
  const tail: string[] = [];
  killed.delete(id);
  const hooks = {
    progress: (stage: string, done: number, total: number) => send("game:progress", { id, stage, done, total }),
    log: (line: string) => {
      tail.push(line);
      if (tail.length > 400) tail.shift();
      send("game:log", { id, line });
    },
  };
  try {
    const clientId = msClientId();
    const account =
      settings.activeAccount && settings.activeAccount !== "offline"
        ? { ...(await accounts.launchAccount(settings.activeAccount, clientId)), clientId }
        : offlineAccount(settings.username);
    // Auto-update mods (per instance): newest working versions before the game starts.
    if (instance.autoBackup) {
      hooks.progress("Backing up worlds", 0, 1);
      await worlds.autoBackupAll(instance).catch((e) => hooks.log(`Backup failed: ${(e as Error).message}`));
    }
    if (instance.autoUpdate && instance.loader !== "vanilla") {
      hooks.progress("Updating mods", 0, 1);
      for (const type of CONTENT_TYPES) {
        try {
          const updates = await content.checkUpdates(instance, type);
          const files = Object.keys(updates);
          for (const [i, file] of files.entries()) {
            hooks.progress("Updating mods", i, files.length);
            await content.update(instance, type, file, contentLog(id)).catch((e) => hooks.log(`Couldn't update ${file}: ${(e as Error).message}`));
          }
          if (files.length) hooks.log(`[content] Updated ${files.length} ${contentDirName(type)}`);
        } catch {
          /* offline: play with what's there */
        }
      }
    }
    if (safe) hooks.log(`Safe mode: ${safeModeOn(id)} mods turned off for this game`);
    hooks.log(`Playing as ${account.username} (${account.userType === "msa" ? "Microsoft account" : "offline"})`);
    const child = await launchInstance(paths, instance, settings, account, hooks, (i) => store.write(i), join);
    running.set(id, child);
    const loader = instance.loader === "vanilla" ? "Vanilla" : instance.loader.charAt(0).toUpperCase() + instance.loader.slice(1);
    playing.set(id, {
      details: `Minecraft ${instance.mcVersion} · ${loader === "Neoforge" ? "NeoForge" : loader}`,
      state: server ? `On ${server.name}` : instance.modpack ? `Modpack: ${instance.modpack.name}` : undefined,
      startedAt: Date.now(),
    });
    updateDiscord();
    send("game:state", { id, running: true });
    if (settings.closeOnLaunch) win?.minimize();
    const started = Date.now();
    child.on("exit", (code) => {
      if (safe) {
        try {
          safeModeOff(id);
          hooks.log("Safe mode over: mods are back on");
        } catch {
          /* tried again at next start */
        }
      }
      try {
        store.update(id, { playTimeMs: (store.get(id).playTimeMs ?? 0) + (Date.now() - started) });
      } catch {
        /* instance deleted meanwhile */
      }
      running.delete(id);
      playing.delete(id);
      updateDiscord();
      send("game:log", { id, line: `Game exited with code ${code}` });
      send("game:state", { id, running: false, code });
      // Crash helper: a game that ends with an error (and wasn't stopped by the player) gets explained.
      if (code !== 0 && code !== null && !killed.has(id)) {
        explainCrash(id, tail.join("\n"), started).then((info) => send("game:crash", { id, info })).catch(() => {});
      }
      if (settings.closeOnLaunch) win?.restore();
    });
  } catch (err) {
    if (safe) safeModeOff(id);
    send("game:state", { id, running: false });
    throw err;
  }
});

ipcMain.handle("game:kill", (_e, id: string) => {
  killed.add(id);
  running.get(id)?.kill();
});

// ---------- "Already installed" prompt ----------
// The setup starts the installed app with this flag instead of reinstalling the same version.

const ALREADY_INSTALLED = "--already-installed";
let prompt: BrowserWindow | null = null;

function showMain() {
  if (win) {
    if (win.isMinimized()) win.restore();
    if (!win.isVisible()) win.show(); // opening the launcher again always brings the window up
    win.focus();
  } else {
    createWindow();
  }
}

function showAlreadyInstalled() {
  if (prompt) {
    prompt.focus();
    return;
  }
  const acrylic = supportsAcrylic();
  prompt = new BrowserWindow({
    width: 460,
    height: 330,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    backgroundColor: acrylic ? "#00000000" : "#10131a",
    ...(acrylic ? { backgroundMaterial: "acrylic" as const } : {}),
    title: "Liquid Launcher",
    icon: path.join(__dirname, "..", "..", "build", "icon.png"),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  prompt.loadFile(path.join(__dirname, "..", "renderer", "installed.html"), {
    query: {
      version: app.getVersion(),
      lang: store.getSettings().language,
      locale: app.getLocale(),
      ...(acrylic ? { acrylic: "1" } : {}),
    },
  });
  prompt.on("closed", () => (prompt = null));
}

ipcMain.handle("installed:choice", (_e, choice: "run" | "close") => {
  if (choice === "run") showMain(); // open the launcher before closing the prompt so the app keeps running
  prompt?.close();
});

// One copy of the launcher at a time; starting it again focuses the open one.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_e, argv) => {
    if (argv.includes(ALREADY_INSTALLED)) showAlreadyInstalled();
    else {
      queueFiles(argv);
      queueInvite(argv);
      showMain();
    }
  });
  app.whenReady().then(() => {
    if (process.argv.includes(ALREADY_INSTALLED)) showAlreadyInstalled();
    else {
      queueFiles(process.argv);
      queueInvite(process.argv);
      lan.start();
      createWindow();
    }
    // "Open with → Liquid Launcher" for mods and packs. The portable build registers the .exe the user ran.
    const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
    if (app.isPackaged && !process.env.LIQUID_NO_FILETYPES) registerFileTypes(exe).catch(() => {});
  });
}
app.on("window-all-closed", () => app.quit());
app.on("before-quit", () => {
  discord.dispose();
  lan.stop();
});
