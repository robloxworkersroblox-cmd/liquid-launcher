// Renders build/icon.svg to build/icon.png (512x512, transparent) using Electron.
// Run with: electron scripts/render-icon.js
const { app, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");

const svg = fs.readFileSync(path.join(__dirname, "..", "build", "icon.svg"), "utf8");
const html = `<html><body style="margin:0;background:transparent">${svg.replace("<svg ", '<svg width="512" height="512" ')}</body></html>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 512, height: 512, show: false, transparent: true, frame: false,
    webPreferences: { offscreen: true },
  });
  win.webContents.setZoomFactor(1);
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await new Promise((r) => setTimeout(r, 500));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 });
  const out = img.resize({ width: 512, height: 512, quality: "best" });
  fs.writeFileSync(path.join(__dirname, "..", "build", "icon.png"), out.toPNG());
  console.log("wrote build/icon.png", out.getSize());
  app.quit();
});
