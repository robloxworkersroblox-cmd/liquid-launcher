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

/** True when the file exists and matches the expected hash (or size, if no hash). */
export function isValid(task: DownloadTask): boolean {
  if (!fs.existsSync(task.dest)) return false;
  if (task.size !== undefined && fs.statSync(task.dest).size !== task.size) return false;
  if (task.sha1) return sha1File(task.dest) === task.sha1;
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
