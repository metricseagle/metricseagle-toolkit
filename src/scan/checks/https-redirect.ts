import type { CheckOutcome, ScanContext } from "../types.js";

const REDIRECTS = new Set([301, 302, 307, 308]);

export function httpsRedirectCheck(ctx: ScanContext): CheckOutcome {
  if (ctx.local) return { status: "skipped", reason: "local target" };
  if (ctx.finalUrl.protocol !== "https:") {
    return {
      status: "failed",
      findings: [
        {
          check: "https-redirect",
          rule: "site-plain-http",
          severity: "high",
          title: "Site served over plain HTTP",
          fix: "Serve the site over HTTPS and redirect every HTTP request to it.",
          evidence: ctx.finalUrl.href,
          locations: [],
        },
      ],
    };
  }
  const r = ctx.httpCheck;
  if (!r) return { status: "skipped", reason: "not checked" };
  if (r.kind === "skipped") return { status: "skipped", reason: r.reason };
  if (r.kind === "no-answer") return { status: "passed", measured: { http: "no answer" } };
  if (REDIRECTS.has(r.status) && r.location && /^https:/i.test(r.location)) {
    return { status: "passed", measured: { http: r.status } };
  }
  return {
    status: "failed",
    findings: [
      {
        check: "https-redirect",
        rule: "http-no-redirect",
        severity: "high",
        title: "Plain HTTP does not redirect to HTTPS",
        fix: "Redirect every http:// request to https:// with a 301.",
        evidence: `HTTP ${r.status}${r.location ? ` → ${r.location}` : ""}`,
        locations: [],
      },
    ],
  };
}
