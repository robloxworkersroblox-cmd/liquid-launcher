// Copies non-TypeScript renderer files (HTML, CSS) into dist/, plus the app icon as the in-app logo.
// Also writes dist/main/secrets.json with the CurseForge API key, taken from the
// CURSEFORGE_API_KEY environment variable or the git-ignored ./curseforge.key file.
// The key ends up inside the built app, never in the public source code.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const src = path.join(root, "src", "renderer");
const out = path.join(root, "dist", "renderer");
fs.mkdirSync(out, { recursive: true });
for (const file of fs.readdirSync(src)) {
  if (file.endsWith(".html") || file.endsWith(".css")) {
    fs.copyFileSync(path.join(src, file), path.join(out, file));
  }
}
fs.copyFileSync(path.join(root, "build", "icon.svg"), path.join(out, "logo.svg"));

const keyFile = path.join(root, "curseforge.key");
const curseforgeKey = (process.env.CURSEFORGE_API_KEY || (fs.existsSync(keyFile) ? fs.readFileSync(keyFile, "utf8") : "")).trim();
fs.mkdirSync(path.join(root, "dist", "main"), { recursive: true });
fs.writeFileSync(path.join(root, "dist", "main", "secrets.json"), JSON.stringify({ curseforgeKey }));
console.log(curseforgeKey ? "CurseForge key: included" : "CurseForge key: none (CurseForge results off)");
