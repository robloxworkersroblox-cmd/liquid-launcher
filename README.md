# Liquid Launcher

A liquid-glass Minecraft: Java Edition launcher built with Electron + TypeScript.

**Download:** get `LiquidLauncher-Setup-<version>.exe` from [Releases](https://github.com/robloxworkersroblox-cmd/liquid-launcher/releases/latest). Run it once; after that open Liquid Launcher from the Start menu or desktop. It updates itself: when a new version is out, it offers to install it.

The source is published so you can see exactly what the launcher does. It is **not** open for reuse: see [LICENSE](LICENSE). Liquid Launcher is not an official Minecraft product and is not associated with Mojang or Microsoft.

## Features
- Installs any release or snapshot from Mojang's version manifest (client jar, libraries, natives, assets, log config), verifying SHA-1 hashes.
- Downloads Mojang's own bundled Java runtime for each game version automatically. You can override it per instance or globally.
- Instances: each has its own game folder (worlds, mods, config), memory, JVM args and window size.
- Servers: saved servers with live status (players, ping, MOTD, icon); Play joins directly.
- Discord status (needs `DISCORD_CLIENT_ID` in `src/main/config.ts`).
- Modpacks: browse Modrinth modpacks and install one as a ready-to-play instance, or import a `.mrpack` file.
- Resource packs and Shaders tabs (Shaders offers to install Iris/Oculus).
- Patch notes: "What's new" after updates and a full list in Settings (edit `src/renderer/changelog.ts` for each release).
- CurseForge in the Catalog (needs a CurseForge API key at build time: put `CURSEFORGE_API_KEY=...` in a git-ignored `.env` file or set it as an environment variable; it is packed into the app at build time, never committed or logged. CurseForge data isn't cached: only ids of installed files are kept, everything else is fetched live, and files whose authors disallow third-party downloads open on curseforge.com instead).
- Open with: the launcher adds itself to Windows' "Open with" list for `.jar`, `.zip` and `.mrpack` (per user, `src/main/filetypes.ts`; it never takes over `.jar`/`.zip`). Opening a file asks which instance to add it to and shows which instances it fits; `.mrpack` becomes a new instance.
- Pre-launch mod check (`src/main/modcheck.ts`, `modfiles.ts`): reads `fabric.mod.json`, `quilt.mod.json`, `mods.toml`/`neoforge.mods.toml` and `mcmod.info` to find mods for the wrong loader or Minecraft version and missing required mods, and can fix them from Modrinth (wrong ones swapped for a working version or turned off).
- Mods tab: browse and search Modrinth filtered to the instance's loader and game version, one-click install with required dependencies, enable/disable, remove, and update checks. Mods added by hand to the `mods` folder show up too.
- Mod loaders: **Fabric** and **Quilt** (via their meta APIs), **Forge** and **NeoForge** (runs the official installer headlessly; Forge 1.12.2 and older are unpacked directly).

## Run
```powershell
npm install
npm start
```
Data lives in `%APPDATA%\.blocklauncher` (`versions/`, `libraries/`, `assets/`, `runtime/` shared; `instances/<id>/minecraft` per instance).

## Build the Windows .exe
```powershell
npm run dist
```
Creates `release/LiquidLauncher-Setup-<version>.exe` (installer with Start menu and desktop shortcuts) and `release/LiquidLauncher-Portable-<version>.exe` (runs without installing). The icon comes from `build/icon.svg`; after editing it, run `npm run icon` to regenerate `build/icon.png`.

Windows gotchas:
- The installer step fails if the project path is very long (NSIS can't handle paths over 260 characters). Build from a short folder such as `C:\dev\liquid-launcher`.
- If unpacking `winCodeSign` fails with "Cannot create symbolic link", turn on Windows Developer Mode or build once from an admin terminal.
- The .exe isn't code-signed, so Windows SmartScreen may warn the first time you run it.

## Layout
- `src/main/core/` — paths, HTTP downloads, rule evaluation, version resolution (`inheritsFrom` merging), installer, Java runtime, launch argument building, instance store
- `src/main/loaders.ts` — Fabric/Quilt/Forge/NeoForge version lists and installers
- `src/main/main.ts`, `preload.ts` — Electron window and IPC
- `src/renderer/` — UI (plain TS, no framework)

## Accounts
Click the **Offline ▾ / Microsoft ▾** pill on the sidebar card to switch accounts.

- **Offline:** type any nickname (3–16 letters, numbers or `_`). Single-player only.
- **Microsoft:** real sign-in (`src/main/auth.ts`): Microsoft OAuth with PKCE in a sign-in window → Xbox Live → XSTS → Minecraft services token → ownership check → profile and skin. Refresh tokens are encrypted with Electron `safeStorage` (Windows DPAPI) in `accounts.json` and renewed automatically before launches.

Microsoft sign-in needs the launcher's own **client ID**, built into the app:
1. In the Azure portal, open App registrations → New registration. Choose "Personal Microsoft accounts only".
2. Under Authentication, add a "Mobile and desktop applications" redirect URI with the value `https://login.microsoftonline.com/common/oauth2/nativeclient`, and enable "Allow public client flows". This is a setting to paste, not a page to open: opening it in a browser just shows Microsoft's generic warning page.
3. Apply to Mojang for Minecraft API access for that client ID. Until it's approved, Minecraft rejects sign-in with a 403.
4. Put the client ID in `src/main/config.ts` (`MS_CLIENT_ID`) and release a new version.

Until then, installed copies show "Microsoft sign-in isn't available yet" and players use offline mode. When running from source, the Accounts dialog shows these steps and a field to test a client ID.

## Launcher updates
On startup the installed launcher checks this repo's latest GitHub Release. If it's newer, a popup offers **Not now** or **Install now** (downloads with progress, then restarts into the new version). The repo is set in `build.publish` in `package.json`.

To release an update:
1. Raise `"version"` in `package.json` (e.g. 0.3.0 → 0.3.1).
2. `npm run dist`.
3. Create a GitHub Release tagged `v<version>` and attach from `release/`: `latest.yml`, `LiquidLauncher-Setup-<version>.exe` and `LiquidLauncher-Setup-<version>.exe.blockmap`:
   ```powershell
   gh release create v0.3.1 release/latest.yml release/LiquidLauncher-Setup-0.3.1.exe release/LiquidLauncher-Setup-0.3.1.exe.blockmap --title "Liquid Launcher 0.3.1" --notes "What changed"
   ```

Installed launchers see it the next time they start. Testing without publishing: set `LIQUID_UPDATE_URL` to a folder served over HTTP and `LIQUID_UPDATE_DRYRUN=1` to download without installing.

## Known gaps
- Forge/NeoForge installs haven't been exercised end-to-end yet.
- No packaging/installer build yet.
