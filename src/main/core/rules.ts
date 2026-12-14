import os from "os";

export interface Rule {
  action: "allow" | "disallow";
  os?: { name?: string; arch?: string; version?: string };
  features?: Record<string, boolean>;
}

export type Features = Record<string, boolean>;

export function osName(): "windows" | "osx" | "linux" {
  if (process.platform === "win32") return "windows";
  if (process.platform === "darwin") return "osx";
  return "linux";
}

function ruleMatches(rule: Rule, features: Features): boolean {
  if (rule.os) {
    if (rule.os.name && rule.os.name !== osName()) return false;
    if (rule.os.arch) {
      const arch = process.arch === "ia32" ? "x86" : process.arch;
      if (rule.os.arch !== arch) return false;
    }
    if (rule.os.version && !new RegExp(rule.os.version).test(os.release())) return false;
  }
  if (rule.features) {
    for (const [key, value] of Object.entries(rule.features)) {
      if ((features[key] ?? false) !== value) return false;
    }
  }
  return true;
}

/** Mojang rule semantics: no rules = allowed; otherwise the last matching rule decides. */
export function rulesAllow(rules: Rule[] | undefined, features: Features = {}): boolean {
  if (!rules || rules.length === 0) return true;
  let allowed = false;
  for (const rule of rules) {
    if (ruleMatches(rule, features)) allowed = rule.action === "allow";
  }
  return allowed;
}
