/**
 * Crash helper: reads the end of the game log (and the crash report, if Minecraft wrote one)
 * and explains the most likely cause in plain words, with a fix the launcher can apply.
 */

export type CrashFix =
  | { kind: "memory"; mb: number }
  | { kind: "lessMemory"; mb: number }
  | { kind: "java" }
  | { kind: "disable"; file: string; name: string }
  | { kind: "modcheck" }
  | { kind: "safe" }
  | { kind: "repair" };

export interface CrashInfo {
  /** Key of the explanation (the UI translates it). */
  cause: "memory" | "tooMuchMemory" | "java" | "mod" | "deps" | "duplicate" | "graphics" | "unknown";
  /** Mod named in the explanation, if any. */
  mod?: string;
  fixes: CrashFix[];
  /** The last lines of the log, for people who want the details. */
  tail: string;
}

export interface CrashContext {
  memoryMb: number;
  totalMb: number;
  modded: boolean;
  /** Enabled mod jars and the ids inside them, to name and turn off a crashing mod. */
  mods: { file: string; name: string; ids: string[] }[];
}

function findMod(ctx: CrashContext, idOrName: string) {
  const key = idOrName.toLowerCase().trim();
  return ctx.mods.find((m) => m.ids.some((i) => i.toLowerCase() === key) || m.name.toLowerCase() === key);
}

export function analyzeCrash(text: string, ctx: CrashContext): CrashInfo {
  const tail = text.split(/\r?\n/).slice(-40).join("\n");
  const has = (re: RegExp) => re.test(text);

  if (has(/OutOfMemoryError|GC overhead limit exceeded|Java heap space/i)) {
    const mb = Math.min(ctx.memoryMb + 2048, Math.max(2048, ctx.totalMb - 2048));
    return { cause: "memory", fixes: mb > ctx.memoryMb ? [{ kind: "memory", mb }] : [], tail };
  }
  if (has(/Could not reserve enough space|Invalid maximum heap size|Cannot allocate memory|There is insufficient memory/i)) {
    return { cause: "tooMuchMemory", fixes: [{ kind: "lessMemory", mb: Math.max(1024, Math.min(ctx.memoryMb - 2048, Math.floor(ctx.totalMb / 2 / 512) * 512)) }], tail };
  }
  if (has(/UnsupportedClassVersionError|has been compiled by a more recent version of the Java Runtime|requires Java \d+/i)) {
    return { cause: "java", fixes: [{ kind: "java" }, { kind: "repair" }], tail };
  }
  if (has(/Duplicate mods? found|Found duplicate mods|Mod .* is already loaded|DuplicateModsFoundException/i)) {
    return { cause: "duplicate", fixes: [{ kind: "modcheck" }], tail };
  }
  if (has(/Incompatible mods? (set )?found|requires (any version|version) .* of|Missing or unsupported mandatory dependencies|ModResolutionException|depends on .* which is missing|Mod resolution failed/i)) {
    return { cause: "deps", fixes: [{ kind: "modcheck" }, { kind: "safe" }], tail };
  }
  if (has(/GLFW error|Pixel format not accelerated|WGL: The driver does not appear to support OpenGL|OpenGL 3\.2 is not supported|EXCEPTION_ACCESS_VIOLATION.*(atio6axx|ig\d+icd|nvoglv)/i)) {
    return { cause: "graphics", fixes: [], tail };
  }
  // A mod named in the crash: "Suspected Mod(s): Name (id)", mixin failures, "Mod File: x.jar", "Caught exception from Name (id)".
  if (ctx.modded) {
    const patterns = [
      /Suspected Mods?:\s*\n?\s*([^\n(]+)\s*\(([\w.-]+)\)/i,
      /Caught exception from ([^(\n]+)\s*\(([\w.-]+)\)/i,
      /Mixin apply for mod ([\w.-]+) failed/i,
      /from mod ([\w.-]+) failed injection check/i,
      /Mod File: .*?([^\\/\n]+\.jar)/i,
    ];
    for (const re of patterns) {
      const m = text.match(re);
      if (!m) continue;
      const hit = (m[2] && findMod(ctx, m[2])) || findMod(ctx, m[1]) || ctx.mods.find((x) => x.file.toLowerCase() === m[1].trim().toLowerCase());
      const name = hit?.name ?? m[1].trim();
      if (/^(minecraft|forge|neoforge|fabric|fabricloader|java)$/i.test(m[2] ?? m[1])) continue;
      return {
        cause: "mod",
        mod: name,
        fixes: [...(hit ? [{ kind: "disable" as const, file: hit.file, name }] : []), { kind: "safe" }],
        tail,
      };
    }
  }
  return { cause: "unknown", fixes: ctx.modded ? [{ kind: "safe" }, { kind: "modcheck" }, { kind: "repair" }] : [{ kind: "repair" }], tail };
}
