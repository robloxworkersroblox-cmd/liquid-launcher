import fs from "fs";
import path from "path";
import { clipboard, nativeImage, shell } from "electron";
import { Paths } from "./core/paths";
import { Store } from "./core/instances";

/** In-game screenshots of every instance, and the player's skin. */

export interface Shot { instanceId: string; instance: string; file: string; time: number; thumb: string }

export class Media {
  constructor(private paths: Paths, private store: Store) {}

  private shotPath(instanceId: string, file: string): string {
    this.store.get(instanceId); // validates the id
    if (file !== path.basename(file) || !/\.(png|jpe?g)$/i.test(file)) throw new Error("Invalid file name");
    return path.join(this.paths.instanceGameDir(instanceId), "screenshots", file);
  }

  /** Newest first, with small thumbnails (so the list loads fast). */
  listShots(): Shot[] {
    const out: Omit<Shot, "thumb">[] = [];
    for (const inst of this.store.list()) {
      const dir = path.join(this.paths.instanceGameDir(inst.id), "screenshots");
      if (!fs.existsSync(dir)) continue;
      for (const file of fs.readdirSync(dir)) {
        if (!/\.(png|jpe?g)$/i.test(file)) continue;
        try {
          out.push({ instanceId: inst.id, instance: inst.name, file, time: fs.statSync(path.join(dir, file)).mtimeMs });
        } catch {
          /* vanished */
        }
      }
    }
    out.sort((a, b) => b.time - a.time);
    return out.slice(0, 300).map((s) => {
      const img = nativeImage.createFromPath(this.shotPath(s.instanceId, s.file));
      return { ...s, thumb: img.isEmpty() ? "" : img.resize({ width: 320, quality: "good" }).toDataURL() };
    });
  }

  viewShot(id: string, file: string): string {
    return nativeImage.createFromPath(this.shotPath(id, file)).toDataURL();
  }
  copyShot(id: string, file: string) {
    clipboard.writeImage(nativeImage.createFromPath(this.shotPath(id, file)));
  }
  showShot(id: string, file: string) {
    shell.showItemInFolder(this.shotPath(id, file));
  }
  /** Moves the screenshot to the Recycle Bin (it can be restored from there). */
  async deleteShot(id: string, file: string) {
    await shell.trashItem(this.shotPath(id, file));
  }

  // ---------- Skin ----------

  private get skinFile() { return path.join(this.paths.root, "skin.png"); }

  skin(): string | null {
    return fs.existsSync(this.skinFile) ? `data:image/png;base64,${fs.readFileSync(this.skinFile).toString("base64")}` : null;
  }

  /** Saves a skin PNG (64×64, or the old 64×32). */
  saveSkin(png: Buffer): string {
    const img = nativeImage.createFromBuffer(png);
    const { width, height } = img.getSize();
    if (width !== 64 || (height !== 64 && height !== 32)) throw new Error("A skin must be a 64×64 (or 64×32) PNG image");
    fs.writeFileSync(this.skinFile, img.toPNG());
    return this.skin()!;
  }

  /** Copies the skin of a Minecraft player (by name) from Mojang. */
  async skinFromPlayer(name: string): Promise<{ skin: string; slim: boolean }> {
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) throw new Error("That isn't a valid Minecraft name");
    const p = await fetch(`https://api.mojang.com/users/profiles/minecraft/${name}`);
    if (p.status === 404 || p.status === 204) throw new Error(`No Minecraft player is called ${name}`);
    if (!p.ok) throw new Error(`Mojang didn't answer (${p.status})`);
    const { id } = (await p.json()) as { id: string };
    const prof = (await (await fetch(`https://sessionserver.mojang.com/session/minecraft/profile/${id}`)).json()) as {
      properties: { name: string; value: string }[];
    };
    const tex = JSON.parse(Buffer.from(prof.properties.find((x) => x.name === "textures")!.value, "base64").toString());
    const skin = tex.textures?.SKIN;
    if (!skin?.url) throw new Error(`${name} uses the default skin`);
    const url = String(skin.url).replace(/^http:/, "https:");
    if (!url.startsWith("https://textures.minecraft.net/")) throw new Error("Unexpected skin address");
    const png = Buffer.from(await (await fetch(url)).arrayBuffer());
    return { skin: this.saveSkin(png), slim: skin.metadata?.model === "slim" };
  }
}
