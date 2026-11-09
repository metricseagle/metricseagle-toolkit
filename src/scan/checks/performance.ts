import type { CheckOutcome, ScanContext } from "../types.js";

export const TTFB_LOW_MS = 800;
export const TTFB_MEDIUM_MS = 2000;
export const WEIGHT_LOW_BYTES = 1_000_000;
export const WEIGHT_MEDIUM_BYTES = 3_000_000;

export function ttfbCheck(ctx: ScanContext): CheckOutcome {
  const ms = ctx.page.ttfbMs;
  const measured = { ms };
  if (ms <= TTFB_LOW_MS) return { status: "passed", measured };
  return {
    status: "failed",
    measured,
    findings: [
      {
        check: "ttfb",
        rule: "ttfb-slow",
        severity: ms > TTFB_MEDIUM_MS ? "medium" : "low",
        title: `Slow server response: ${ms} ms to first byte`,
        fix: "Check server-side rendering, database queries and caching for this page first.",
        evidence: `${ms} ms`,
        locations: [],
      },
    ],
  };
}

export function pageWeightCheck(ctx: ScanContext): CheckOutcome {
  const htmlBytes = ctx.page.wireBytes;
  const scriptBytes = ctx.scriptResponses.reduce((sum, r) => sum + r.wireBytes, 0);
  const bytes = htmlBytes + scriptBytes;
  const measured = { bytes, htmlBytes, scriptBytes, scriptsCounted: ctx.scriptResponses.length };
  if (bytes <= WEIGHT_LOW_BYTES) return { status: "passed", measured };
  const kb = Math.round(bytes / 1000);
  return {
    status: "failed",
    measured,
    findings: [
      {
        check: "page-weight",
        rule: "page-heavy",
        severity: bytes > WEIGHT_MEDIUM_BYTES ? "medium" : "low",
        title: `Heavy page: ${kb} KB of HTML and same-origin JavaScript`,
        fix: "Split large bundles and drop unused dependencies, starting with the biggest script.",
        evidence: `${bytes} bytes`,
        locations: [],
      },
    ],
  };
}
