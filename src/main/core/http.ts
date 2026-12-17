import fs from "fs";
import path from "path";
import crypto from "crypto";

const USER_AGENT = "LiquidLauncher/0.5";

export async function fetchJson<T = any>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) throw new Error(`GET ${url} failed: ${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

export async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) throw new Error(`GET ${url} failed: ${res.status} ${res.statusText}`);
  return await res.text();
}

export function sha1File(file: string): string {
  return crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex");
}

export interface DownloadTask {
  url: string;
  dest: string;
  sha1?: string;
  size?: number;
}

// "Launch faster": files already checked against their SHA-1 are remembered (with their size
// and date), so the next Play doesn't hash thousands of game files again. A changed file is
// noticed by its size/date and checked again.
let verifiedFile: string | null = null;
let verified = new Map<string, string>();
let saveTimer: NodeJS.Timeout | null = null;
export function setVerifyCache(file: string) {
  verifiedFile = file;
  try {
    verified = new Map(Object.entries(JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, string>));
  } catch {
    verified = new Map();
  }
}
function remember(dest: string, sha1: string) {
  if (!verifiedFile) return;
  try {
    const st = fs.statSync(dest);
    verified.set(dest, `${sha1}:${st.size}:${Math.floor(st.mtimeMs)}`);
  } catch {
    return;
  }
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.writeFileSync(verifiedFile!, JSON.stringify(Object.fromEntries(verified)));
    } catch {
      /* only a speed-up */
    }
  }, 1500);
}

/** True when the file exists and matches the expected hash (or size, if no hash). */
export function isValid(task: DownloadTask): boolean {
  if (!fs.existsSync(task.dest)) return false;
  const st = fs.statSync(task.dest);
  if (task.size !== undefined && st.size !== task.size) return false;
  if (task.sha1) {
    if (verified.get(task.dest) === `${task.sha1}:${st.size}:${Math.floor(st.mtimeMs)}`) return true;
    const ok = sha1File(task.dest) === task.sha1;
    if (ok) remember(task.dest, task.sha1);
    return ok;
  }
  return true;
}

export async function downloadFile(task: DownloadTask, retries = 3): Promise<void> {
  if (isValid(task)) return;
  fs.mkdirSync(path.dirname(task.dest), { recursive: true });
  let lastErr: unknown;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const res = await fetch(task.url, { headers: { "User-Agent": USER_AGENT } });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${task.url}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (task.sha1) {
        const got = crypto.createHash("sha1").update(buf).digest("hex");
        if (got !== task.sha1) throw new Error(`SHA-1 mismatch for ${task.url}`);
      }
      const tmp = `${task.dest}.part`;
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, task.dest);
      if (task.sha1) remember(task.dest, task.sha1);
      return;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

/** Downloads many files with bounded concurrency, reporting progress as files finish. */
export async function downloadAll(
  tasks: DownloadTask[],
  onProgress: (done: number, total: number) => void,
  concurrency = 16,
): Promise<void> {
  let next = 0;
  let done = 0;
  const total = tasks.length;
  onProgress(0, total);
  const worker = async () => {
    while (next < tasks.length) {
      const task = tasks[next++];
      await downloadFile(task);
      onProgress(++done, total);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
}
