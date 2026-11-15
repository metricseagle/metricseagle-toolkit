import type { CheckOutcome, ScanContext } from "../types.js";

export function pageStatusCheck(ctx: ScanContext): CheckOutcome {
  const status = ctx.page.status;
  if (status < 400) return { status: "passed", measured: { status } };
  return {
    status: "failed",
    measured: { status },
    findings: [
      {
        check: "page-status",
        rule: "page-error-status",
        severity: "high",
        title: `Page returned ${status}`,
        fix: "Fix the page so it returns 200, or scan the URL your visitors actually land on.",
        evidence: String(status),
        locations: [],
      },
    ],
  };
}
