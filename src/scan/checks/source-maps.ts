import type { CheckOutcome, Location, ScanContext } from "../types.js";

export function sourceMapsCheck(ctx: ScanContext): CheckOutcome {
  if (!ctx.isHtml) return { status: "skipped", reason: "not an HTML page" };
  if (ctx.maps.length === 0) return { status: "passed" };
  const seen = new Set<string>();
  const locations: Location[] = [];
  for (const m of ctx.maps) {
    if (seen.has(m.mapUrl)) continue;
    seen.add(m.mapUrl);
    locations.push({ url: m.mapUrl, line: null, column: null, originalSource: null });
  }
  return {
    status: "failed",
    findings: [
      {
        check: "source-maps",
        rule: "public-source-maps",
        severity: "high",
        title: "Public source maps",
        fix: "Stop uploading .map files to production, or restrict them to your error tracker.",
        evidence: null,
        locations,
      },
    ],
  };
}
