// Copies non-TypeScript renderer files (HTML, CSS) into dist/, plus the app icon as the in-app logo.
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
