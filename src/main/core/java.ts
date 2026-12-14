import fs from "fs";
import path from "path";
import { Paths } from "./paths";
import { DownloadTask, downloadAll, fetchJson } from "./http";
import { ResolvedVersion } from "./versions";

// Mojang's official Java runtime index (the same one the vanilla launcher uses).
const RUNTIME_INDEX =
  "https://piston-meta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json";

function runtimePlatform(): string {
  const { platform, arch } = process;
  if (platform === "win32") return arch === "arm64" ? "windows-arm64" : arch === "ia32" ? "windows-x86" : "windows-x64";
  if (platform === "darwin") return arch === "arm64" ? "mac-os-arm64" : "mac-os";
  return arch === "ia32" ? "linux-i386" : "linux";
}

function javaExecutable(home: string): string {
  if (process.platform === "win32") return path.join(home, "bin", "javaw.exe");
  if (process.platform === "darwin") return path.join(home, "jre.bundle", "Contents", "Home", "bin", "java");
  return path.join(home, "bin", "java");
}

interface RuntimeFile {
  type: "file" | "directory" | "link";
  executable?: boolean;
  target?: string;
  downloads?: { raw: { url: string; sha1: string; size: number } };
}

/**
 * Returns a Java executable suitable for this Minecraft version, installing Mojang's
 * bundled runtime (e.g. java-runtime-delta = Java 21) into the data folder if needed.
 */
export async function ensureJava(
  paths: Paths,
  version: ResolvedVersion,
  onProgress: (done: number, total: number) => void,
): Promise<string> {
  const component = version.javaVersion?.component ?? "jre-legacy";
  const home = path.join(paths.runtime, component);
  const exe = javaExecutable(home);
  const marker = path.join(home, ".installed");
  if (fs.existsSync(marker) && fs.existsSync(exe)) return exe;

  const index = await fetchJson<Record<string, Record<string, { manifest: { url: string } }[]>>>(RUNTIME_INDEX);
  const entry = index[runtimePlatform()]?.[component]?.[0];
  if (!entry) {
    throw new Error(
      `Mojang has no "${component}" Java runtime for ${runtimePlatform()}. Set a Java path in the instance settings.`,
    );
  }
  const manifest = await fetchJson<{ files: Record<string, RuntimeFile> }>(entry.manifest.url);

  const tasks: DownloadTask[] = [];
  const executables: string[] = [];
  const links: [string, string][] = [];
  for (const [rel, file] of Object.entries(manifest.files)) {
    const dest = path.join(home, rel);
    if (file.type === "directory") fs.mkdirSync(dest, { recursive: true });
    else if (file.type === "link" && file.target) links.push([dest, file.target]);
    else if (file.type === "file" && file.downloads) {
      tasks.push({ url: file.downloads.raw.url, dest, sha1: file.downloads.raw.sha1, size: file.downloads.raw.size });
      if (file.executable) executables.push(dest);
    }
  }
  await downloadAll(tasks, onProgress, 8);

  if (process.platform !== "win32") {
    for (const file of executables) fs.chmodSync(file, 0o755);
    for (const [dest, target] of links) {
      if (!fs.existsSync(dest)) fs.symlinkSync(target, dest);
    }
  }
  fs.writeFileSync(marker, new Date().toISOString());
  return exe;
}
