import { CHECK_ORDER, SEVERITY_ORDER, type Finding, type Severity } from "./types.js";

const WEIGHT: Record<Severity, number> = { critical: 30, high: 15, medium: 7, low: 3, info: 0 };

/** FR-021, FR-022: start at 100, subtract per finding, floor 0, cap 40 with any critical. */
export function computeScore(findings: Finding[]): number {
  let score = 100;
  for (const f of findings) score -= WEIGHT[f.severity];
  score = Math.max(0, score);
  if (findings.some((f) => f.severity === "critical")) score = Math.min(score, 40);
  return score;
}

export function countBySeverity(findings: Finding[]): Record<Severity, number> {
  const counts: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) counts[f.severity]++;
  return counts;
}

function locKey(f: Finding): [string, number, number] {
  const l = f.locations[0];
  return [l?.url ?? "", l?.line ?? 0, l?.column ?? 0];
}

/** Severity, then check order, then first location (data-model, Finding). */
export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort((a, b) => {
    const s = SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity);
    if (s) return s;
    const c = CHECK_ORDER.indexOf(a.check) - CHECK_ORDER.indexOf(b.check);
    if (c) return c;
    const [au, al, ac] = locKey(a);
    const [bu, bl, bc] = locKey(b);
    if (au !== bu) return au < bu ? -1 : 1;
    if (al !== bl) return al - bl;
    if (ac !== bc) return ac - bc;
    return a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0;
  });
}
