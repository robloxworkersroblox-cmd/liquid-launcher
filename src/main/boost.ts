import os from "os";
import { Instance, Store } from "./core/instances";
import { ContentManager, mrGet, API } from "./modrinth";

/**
 * "Performance boost": the well-known FPS / memory mods that fit the instance, plus a
 * memory setting picked for this PC. Only adds what's missing; never removes anything.
 */

interface Candidate { slug: string; title: string; why: string }

// Rendering engine: Sodium where it exists, Embeddium on older Forge/NeoForge.
const RENDERERS = ["sodium", "embeddium"];
const OTHERS: Candidate[] = [
  { slug: "lithium", title: "Lithium", why: "faster game logic" },
  { slug: "ferrite-core", title: "FerriteCore", why: "less memory" },
  { slug: "modernfix", title: "ModernFix", why: "faster loading, less memory" },
  { slug: "entityculling", title: "Entity Culling", why: "skips hidden mobs and chests" },
  { slug: "immediatelyfast", title: "ImmediatelyFast", why: "faster text, maps and HUD" },
  { slug: "dynamic-fps", title: "Dynamic FPS", why: "saves power when the game is in the background" },
];
// Files that already do the renderer's job (or clash with Sodium).
const RENDERER_FILES = /^(sodium|embeddium|rubidium|optifine|optifabric|magnesium|xenon)/i;

export interface BoostPlan {
  mods: { slug: string; title: string; why: string }[];
  memoryMb: number;
  currentMemoryMb: number;
  vanilla: boolean;
}

/** RAM for the game: enough for the mods, leaving the rest of the PC room to breathe. */
export function suggestMemory(totalMb: number, modCount: number): number {
  const gb = totalMb / 1024;
  if (gb < 6) return 2048;
  if (gb < 10) return modCount > 60 ? 4096 : 3072;
  if (gb < 20) return modCount > 100 ? 6144 : 4096;
  return modCount > 150 ? 8192 : 6144;
}

export class Booster {
  constructor(private store: Store, private content: ContentManager) {}

  async plan(instance: Instance): Promise<BoostPlan> {
    const installed = this.content.list(instance, "mod");
    const settings = this.store.getSettings();
    const memoryMb = suggestMemory(os.totalmem() / 1024 / 1024, installed.length + 7);
    const plan: BoostPlan = { mods: [], memoryMb, currentMemoryMb: instance.memoryMb ?? settings.memoryMb, vanilla: instance.loader === "vanilla" };
    if (plan.vanilla) return plan;

    const ids = new Set(installed.map((m) => m.meta?.projectId).filter(Boolean));
    const projectIds = await Promise.all(
      [...RENDERERS, ...OTHERS.map((o) => o.slug)].map((slug) =>
        mrGet<{ id: string }>(`${API}/project/${slug}`).then((p) => [slug, p.id] as const).catch(() => [slug, ""] as const),
      ),
    );
    const idOf = new Map(projectIds);
    const has = (slug: string) => ids.has(idOf.get(slug)) || installed.some((m) => m.filename.toLowerCase().startsWith(slug.replace(/-/g, "")) || m.filename.toLowerCase().startsWith(slug));

    if (!installed.some((m) => RENDERER_FILES.test(m.filename)) && !RENDERERS.some(has)) {
      for (const slug of RENDERERS) {
        if (await this.content.compatible(instance, "mod", slug)) {
          plan.mods.push({ slug, title: slug === "sodium" ? "Sodium" : "Embeddium", why: "much faster rendering (more FPS)" });
          break;
        }
      }
    }
    const fits = await Promise.all(OTHERS.map(async (o) => (!has(o.slug) && (await this.content.compatible(instance, "mod", o.slug)) ? o : null)));
    plan.mods.push(...(fits.filter(Boolean) as Candidate[]));
    return plan;
  }

  async apply(instance: Instance, log: (msg: string) => void): Promise<{ installed: string[]; failed: string[]; memoryMb: number }> {
    const plan = await this.plan(instance);
    const installed: string[] = [];
    const failed: string[] = [];
    for (const m of plan.mods) {
      try {
        const r = await this.content.install(instance, "mod", m.slug, log);
        installed.push(...r.installed);
      } catch (err) {
        log(`Couldn't add ${m.title}: ${(err as Error).message}`);
        failed.push(m.title);
      }
    }
    this.store.update(instance.id, { memoryMb: plan.memoryMb });
    return { installed: [...new Set(installed)], failed, memoryMb: plan.memoryMb };
  }
}
