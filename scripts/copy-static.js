// Copies non-TypeScript renderer files (HTML, CSS) into dist/, plus the app icon as the in-app logo.
// Also writes dist/main/secrets.json with the CurseForge API key, taken from the
// CURSEFORGE_API_KEY environment variable or the git-ignored ./.env file.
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

// CurseForge API key: from the environment, or from the git-ignored .env file. Never logged.
function readEnvFile(file) {
  if (!fs.existsSync(file)) return {};
  const vars = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith("#")) vars[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return vars;
}
const curseforgeKey = (process.env.CURSEFORGE_API_KEY || readEnvFile(path.join(root, ".env")).CURSEFORGE_API_KEY || "").trim();
fs.mkdirSync(path.join(root, "dist", "main"), { recursive: true });
fs.writeFileSync(path.join(root, "dist", "main", "secrets.json"), JSON.stringify({ curseforgeKey }));
console.log(curseforgeKey ? "CurseForge key: included" : "CurseForge key: none (CurseForge results off)");
