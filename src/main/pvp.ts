import { Instance } from "./core/instances";
import { API, ContentManager, mrGet } from "./modrinth";

/**
 * The PvP tab: ready-made packs of well-known Modrinth mods. Each instance only gets the
 * ones that exist for its Minecraft version and loader; nothing that gives an unfair edge
 * (no minimaps, x-ray or auto-clickers), so they're fine on PvP servers.
 */
export const PVP_PACKS: { id: string; icon: string; slugs: string[] }[] = [
  { id: "performance", icon: "⚔️", slugs: ["sodium", "lithium", "ferrite-core", "entityculling", "immediatelyfast", "krypton", "modernfix"] },
  { id: "tools", icon: "🎯", slugs: ["appleskin", "zoomify", "betterf3", "status-effect-bars", "toggle-sprint-display", "mouse-tweaks", "raised"] },
  {
    id: "visuals",
    icon: "✨",
    slugs: ["enoughvisuals", "3dskinlayers", "not-enough-animations", "continuity", "lambdynamiclights", "visuality", "particle-rain",
      "entity-model-features", "entitytexturefeatures", "cull-leaves", "first-person-model"],
  },
];

interface Project { id: string; slug: string; title: string; icon_url?: string | null }
const projectCache = new Map<string, Project>();
const fitCache = new Map<string, boolean>();

export interface PvpPackView {
  id: string;
  icon: string;
  mods: { slug: string; title: string; icon: string | null; fits: boolean; installed: boolean }[];
}

async function projects(): Promise<Map<string, Project>> {
  const missing = PVP_PACKS.flatMap((p) => p.slugs).filter((s) => !projectCache.has(s));
  if (missing.length) {
    const list = await mrGet<Project[]>(`${API}/projects?ids=${encodeURIComponent(JSON.stringify(missing))}`);
    for (const p of list) projectCache.set(p.slug, p);
  }
  return projectCache;
}

export async function pvpPacks(inst: Instance, content: ContentManager): Promise<PvpPackView[]> {
  if (inst.loader === "vanilla") return PVP_PACKS.map((p) => ({ id: p.id, icon: p.icon, mods: [] }));
  const byslug = await projects();
  const installed = new Set(content.list(inst, "mod").filter((m) => m.enabled).map((m) => m.meta?.projectId).filter(Boolean) as string[]);
  const key = `${inst.loader}:${inst.mcVersion}`;
  const all = [...new Set(PVP_PACKS.flatMap((p) => p.slugs))];
  await Promise.all(
    all.map(async (slug) => {
      const p = byslug.get(slug);
      if (!p || fitCache.has(`${key}:${slug}`)) return;
      fitCache.set(`${key}:${slug}`, await content.compatible(inst, "mod", p.id));
    }),
  );
  return PVP_PACKS.map((pack) => ({
    id: pack.id,
    icon: pack.icon,
    mods: pack.slugs
      .map((slug) => byslug.get(slug))
      .filter((p): p is Project => !!p)
      .map((p) => ({ slug: p.slug, title: p.title, icon: p.icon_url ?? null, fits: !!fitCache.get(`${key}:${p.slug}`), installed: installed.has(p.id) })),
  }));
}

export async function installPvpPack(inst: Instance, content: ContentManager, packId: string, log: (m: string) => void) {
  const view = (await pvpPacks(inst, content)).find((p) => p.id === packId);
  if (!view) throw new Error("Unknown pack");
  const added: string[] = [];
  const failed: string[] = [];
  for (const m of view.mods.filter((x) => x.fits && !x.installed)) {
    try {
      const r = await content.install(inst, "mod", m.slug, log);
      added.push(...r.installed);
    } catch {
      failed.push(m.title);
    }
  }
  return { added: [...new Set(added)], failed };
}
