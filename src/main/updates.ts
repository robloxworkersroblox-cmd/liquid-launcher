import { app, ipcMain, WebContents } from "electron";
import { autoUpdater, UpdateInfo } from "electron-updater";

/*
 * Launcher self-updates.
 *
 * On startup the installed app checks the update address (build.publish.url in
 * package.json, baked into the app at build time) for latest.yml. If it names a
 * newer version, the window shows a popup: "Not now" dismisses it until the next
 * start; "Install now" downloads the new setup (with progress), then quits and
 * runs it silently, reopening the launcher afterwards.
 *
 * Testing: LIQUID_UPDATE_URL overrides the address; LIQUID_UPDATE_DRYRUN=1
 * downloads but doesn't install.
 */

export type UpdateEvent =
  | { type: "available"; version: string; current: string; notes?: string }
  | { type: "progress"; percent: number }
  | { type: "downloaded" }
  | { type: "error"; message: string };

let target: WebContents | null = null;
let available: UpdateInfo | null = null;
let downloading = false;

function send(e: UpdateEvent) {
  if (target && !target.isDestroyed()) target.send("update:event", e);
}

function notesText(info: UpdateInfo): string | undefined {
  const n = info.releaseNotes;
  if (!n) return undefined;
  const raw = typeof n === "string" ? n : n.map((x) => x.note ?? "").join("\n");
  // GitHub sends release notes as HTML: keep list items as "•" lines, drop the rest of the markup.
  const text = raw
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<\/(li|p|h\d)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text.slice(0, 900) || undefined;
}

export function initUpdates() {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.logger = null;

  const overrideUrl = process.env.LIQUID_UPDATE_URL;
  if (overrideUrl) {
    autoUpdater.setFeedURL({ provider: "generic", url: overrideUrl });
    autoUpdater.forceDevUpdateConfig = true;
  }

  autoUpdater.on("update-available", (info) => {
    available = info;
    send({ type: "available", version: info.version, current: app.getVersion(), notes: notesText(info) });
  });
  autoUpdater.on("download-progress", (p) => send({ type: "progress", percent: Math.round(p.percent) }));
  autoUpdater.on("update-downloaded", () => {
    send({ type: "downloaded" });
    if (process.env.LIQUID_UPDATE_DRYRUN) return;
    // Give the popup a moment to say "Restarting…", then run the new setup silently and relaunch.
    setTimeout(() => autoUpdater.quitAndInstall(true, true), 800);
  });
  autoUpdater.on("error", (err) => {
    // A failed background check stays silent; only report errors the user asked for.
    if (downloading) {
      downloading = false;
      send({ type: "error", message: String(err?.message ?? err).split("\n")[0] });
    }
  });

  ipcMain.handle("update:install", async () => {
    if (!available || downloading) return;
    downloading = true;
    await autoUpdater.downloadUpdate();
  });
}

export type ManualCheck = "available" | "none" | "error" | "dev";

/** "Check for updates" in Settings: same check, but tells the caller what it found. */
export async function checkNow(contents: WebContents): Promise<ManualCheck> {
  target = contents;
  if (!app.isPackaged && !process.env.LIQUID_UPDATE_URL) return "dev";
  try {
    const result = await autoUpdater.checkForUpdates();
    return result?.isUpdateAvailable ? "available" : "none"; // "available" also opens the popup
  } catch {
    return "error";
  }
}

/** Checks once for a newer version and reports it to this window. */
export function checkForUpdates(contents: WebContents) {
  target = contents;
  if (!app.isPackaged && !process.env.LIQUID_UPDATE_URL) return; // dev runs have nothing to update
  autoUpdater.checkForUpdates().catch(() => {
    /* offline or no update address: skip quietly */
  });
}
