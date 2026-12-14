import fs from "fs";
import path from "path";

/** Keys added at build time (see scripts/copy-static.js). Never stored in the source code. */
interface Secrets {
  curseforgeKey: string;
}

let cached: Secrets | null = null;

export function secrets(): Secrets {
  if (!cached) {
    try {
      cached = { curseforgeKey: "", ...JSON.parse(fs.readFileSync(path.join(__dirname, "secrets.json"), "utf8")) };
    } catch {
      cached = { curseforgeKey: "" };
    }
  }
  return cached!;
}
