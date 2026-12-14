import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } from "electron";
import os from "os";
import path from "path";
import fs from "fs";
import { ChildProcess } from "child_process";
import { Paths } from "./core/paths";
import { Instance, InstanceInput, LoaderType, Settings, Store } from "./core/instances";
import { getManifest } from "./core/versions";
import { launchInstance, offlineAccount } from "./core/launch";
import { listLoaderVersions } from "./loaders";
import { ModManager, SearchParams } from "./modrinth";
import { AccountStore } from "./auth";
import { checkForUpdates, checkNow, initUpdates } from "./updates";
import { MS_CLIENT_ID } from "./config";

const paths = new Paths(path.join(app.getPath("appData"), ".blocklauncher")); // folder name kept so existing instances and worlds stay
paths.ensure();
const store = new Store(paths);
const mods = new ModManager(paths);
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
  win = new BrowserWindow({
    width: 1100,
    height: 700,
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
  win.on("closed", () => (win = null));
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
ipcMain.handle("instances:openFolder", (_e, id: string, sub?: string) => {
  store.get(id); // validate
  const dir = sub === "mods" ? path.join(paths.instanceGameDir(id), "mods") : paths.instanceGameDir(id);
  fs.mkdirSync(dir, { recursive: true });
  return shell.openPath(dir);
});

const modLog = (id: string) => (line: string) => send("game:log", { id, line: `[mods] ${line}` });
ipcMain.handle("mods:search", (_e, id: string, params: SearchParams) => mods.searchFor(store.get(id), params));
ipcMain.handle("mods:list", (_e, id: string) => mods.list(store.get(id)));
ipcMain.handle("mods:installedProjects", (_e, id: string) => mods.installedProjects(store.get(id)));
ipcMain.handle("mods:install", (_e, id: string, projectId: string) => mods.install(store.get(id), projectId, modLog(id)));
ipcMain.handle("mods:setEnabled", (_e, id: string, file: string, on: boolean) => mods.setEnabled(store.get(id), file, on));
ipcMain.handle("mods:remove", (_e, id: string, file: string) => mods.remove(store.get(id), file));
ipcMain.handle("mods:checkUpdates", (_e, id: string) => mods.checkUpdates(store.get(id)));
ipcMain.handle("mods:update", (_e, id: string, file: string) => mods.update(store.get(id), file, modLog(id)));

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
ipcMain.handle("settings:set", (_e, patch: Partial<Settings>) => store.saveSettings(patch));

ipcMain.handle("game:launch", async (_e, id: string) => {
  if (running.has(id)) throw new Error("This instance is already running");
  const instance = store.get(id);
  const settings = store.getSettings();
  const hooks = {
    progress: (stage: string, done: number, total: number) => send("game:progress", { id, stage, done, total }),
    log: (line: string) => send("game:log", { id, line }),
  };
  try {
    const clientId = msClientId();
    const account =
      settings.activeAccount && settings.activeAccount !== "offline"
        ? { ...(await accounts.launchAccount(settings.activeAccount, clientId)), clientId }
        : offlineAccount(settings.username);
    hooks.log(`Playing as ${account.username} (${account.userType === "msa" ? "Microsoft account" : "offline"})`);
    const child = await launchInstance(paths, instance, settings, account, hooks, (i) => store.write(i));
    running.set(id, child);
    send("game:state", { id, running: true });
    if (settings.closeOnLaunch) win?.minimize();
    child.on("exit", (code) => {
      running.delete(id);
      send("game:log", { id, line: `Game exited with code ${code}` });
      send("game:state", { id, running: false, code });
      if (settings.closeOnLaunch) win?.restore();
    });
  } catch (err) {
    send("game:state", { id, running: false });
    throw err;
  }
});

ipcMain.handle("game:kill", (_e, id: string) => {
  running.get(id)?.kill();
});

// ---------- "Already installed" prompt ----------
// The setup starts the installed app with this flag instead of reinstalling the same version.

const ALREADY_INSTALLED = "--already-installed";
let prompt: BrowserWindow | null = null;

function showMain() {
  if (win) {
    if (win.isMinimized()) win.restore();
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
    else showMain();
  });
  app.whenReady().then(() => {
    if (process.argv.includes(ALREADY_INSTALLED)) showAlreadyInstalled();
    else createWindow();
  });
}
app.on("window-all-closed", () => app.quit());
