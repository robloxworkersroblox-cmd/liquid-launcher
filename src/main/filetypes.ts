import { execFile } from "child_process";
import path from "path";

/**
 * Puts Liquid Launcher in Windows' "Open with" list for .jar, .zip and .mrpack files
 * (per user, no admin needed). It never takes over .jar or .zip: Java and Explorer keep
 * those. A .mrpack opens with the launcher on double-click only if nothing else claims it.
 */

export const PROG_ID = "LiquidLauncher.File";
const EXTS = [".jar", ".zip", ".mrpack"];

function reg(args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile("reg.exe", args, { windowsHide: true }, (err, stdout) => resolve(err ? null : stdout));
  });
}

const add = (key: string, value: string | null, data: string, type = "REG_SZ") =>
  reg(["add", key, ...(value === null ? ["/ve"] : ["/v", value]), "/t", type, "/d", data, "/f"]);

/** Registers `exe` (the installed or portable launcher). Cheap when nothing changed. */
export async function registerFileTypes(exe: string, root = "HKCU\\Software\\Classes"): Promise<boolean> {
  if (process.platform !== "win32") return false;
  const command = `"${exe}" "%1"`;
  const current = await reg(["query", `${root}\\${PROG_ID}\\shell\\open\\command`, "/ve"]);
  const upToDate = current?.includes(command) ?? false;
  if (!upToDate) {
    await add(`${root}\\${PROG_ID}`, null, "Minecraft mod or pack");
    await add(`${root}\\${PROG_ID}`, "FriendlyTypeName", "Minecraft mod or pack");
    await add(`${root}\\${PROG_ID}\\DefaultIcon`, null, `"${exe}",0`);
    await add(`${root}\\${PROG_ID}\\shell\\open`, "FriendlyAppName", "Liquid Launcher");
    await add(`${root}\\${PROG_ID}\\shell\\open\\command`, null, command);
    const app = `${root}\\Applications\\${path.basename(exe)}`;
    await add(app, "FriendlyAppName", "Liquid Launcher");
    await add(`${app}\\shell\\open\\command`, null, command);
    for (const ext of EXTS) await add(`${app}\\SupportedTypes`, ext, "");
  }
  for (const ext of EXTS) {
    const has = await reg(["query", `${root}\\${ext}\\OpenWithProgids`, "/v", PROG_ID]);
    if (!has) await add(`${root}\\${ext}\\OpenWithProgids`, PROG_ID, "", "REG_NONE");
  }
  // .mrpack: open on double-click unless another app (e.g. Modrinth's) already does.
  const mr = await reg(["query", "HKCR\\.mrpack", "/ve"]);
  const owner = mr?.match(/REG_SZ\s+(.+)/)?.[1]?.trim();
  if (!owner && root.startsWith("HKCU\\Software\\Classes")) await add(`${root}\\.mrpack`, null, PROG_ID);
  return !upToDate;
}

/** Files passed on the command line ("Open with", double-click, or several at once). */
export function filesFromArgs(argv: string[], exists: (p: string) => boolean): string[] {
  return argv
    .slice(1)
    .filter((a) => !a.startsWith("-") && EXTS.some((e) => a.toLowerCase().endsWith(e)))
    .filter((a) => exists(a));
}
