// Research R10. Headers are read from the final page response.
import type { CheckOutcome, Finding, ScanContext } from "../types.js";

export const HSTS_MIN_MAX_AGE = 15_768_000;

function header(ctx: ScanContext, name: string): string | null {
  const v = ctx.page.headers[name];
  if (v === undefined) return null;
  return Array.isArray(v) ? v.join(", ") : v;
}

function finding(
  check: Finding["check"],
  rule: string,
  severity: Finding["severity"],
  title: string,
  fix: string,
  evidence: string | null = null,
): CheckOutcome {
  return {
    status: "failed",
    findings: [{ check, rule, severity, title, fix, evidence, locations: [] }],
  };
}

type Policy = Map<string, string[]>;

export function parseCsp(value: string): Policy[] {
  return value
    .split(",")
    .map((policy) => {
      const map: Policy = new Map();
      for (const directive of policy.split(";")) {
        const [name, ...tokens] = directive.trim().split(/\s+/);
        if (!name) continue;
        const key = name.toLowerCase();
        if (!map.has(key)) map.set(key, tokens);
      }
      return map;
    })
    .filter((p) => p.size > 0);
}

type Weakness = "unsafe-inline" | "wildcard" | "no-script-policy" | null;

function weakness(policy: Policy): Weakness {
  const tokens = policy.get("script-src") ?? policy.get("default-src");
  if (!tokens) return "no-script-policy";
  const lower = tokens.map((t) => t.toLowerCase());
  if (lower.includes("*")) return "wildcard";
  const hasNonceOrHash = lower.some((t) => /^'(nonce-|sha256-|sha384-|sha512-)/.test(t));
  if (lower.includes("'unsafe-inline'") && !hasNonceOrHash) return "unsafe-inline";
  return null;
}

export function cspCheck(ctx: ScanContext): CheckOutcome {
  const value = header(ctx, "content-security-policy") ?? ctx.metaCsp;
  if (!value || parseCsp(value).length === 0) {
    return finding(
      "header-csp",
      "csp-missing",
      "medium",
      "No Content-Security-Policy header",
      "Add a Content-Security-Policy header that limits scripts to your own origin.",
    );
  }
  // Several policies all apply; the page is only as weak as the strictest one.
  const weaknesses = parseCsp(value).map(weakness);
  if (weaknesses.some((w) => w === null)) return { status: "passed" };
  const w = weaknesses[0];
  if (w === "wildcard") {
    return finding(
      "header-csp",
      "csp-wildcard",
      "low",
      "Content-Security-Policy allows scripts from any source",
      "Replace * in script-src with the exact origins you load scripts from.",
    );
  }
  if (w === "unsafe-inline") {
    return finding(
      "header-csp",
      "csp-unsafe-inline",
      "low",
      "Content-Security-Policy allows inline scripts",
      "Replace 'unsafe-inline' in script-src with nonces or hashes.",
    );
  }
  return finding(
    "header-csp",
    "csp-no-script-policy",
    "low",
    "Content-Security-Policy does not restrict scripts",
    "Add a script-src or default-src directive that limits scripts to your own origin.",
  );
}

export function hstsCheck(ctx: ScanContext): CheckOutcome {
  if (ctx.local) return { status: "skipped", reason: "local target" };
  if (ctx.finalUrl.protocol !== "https:") return { status: "skipped", reason: "not HTTPS" };
  const value = header(ctx, "strict-transport-security");
  if (!value) {
    return finding(
      "header-hsts",
      "hsts-missing",
      "medium",
      "No Strict-Transport-Security header",
      "Add Strict-Transport-Security: max-age=31536000; includeSubDomains.",
    );
  }
  const m = /max-age\s*=\s*"?(\d+)"?/i.exec(value);
  const maxAge = m ? Number(m[1]) : 0;
  if (maxAge < HSTS_MIN_MAX_AGE) {
    return finding(
      "header-hsts",
      "hsts-short",
      "medium",
      "Strict-Transport-Security max-age is under 6 months",
      "Raise the HSTS max-age to at least 15768000 seconds (6 months), ideally 31536000.",
      value,
    );
  }
  return { status: "passed", measured: { maxAge } };
}

export function framingCheck(ctx: ScanContext): CheckOutcome {
  // Only the CSP header counts: browsers ignore frame-ancestors in a <meta> CSP.
  const csp = header(ctx, "content-security-policy");
  if (csp && parseCsp(csp).some((p) => p.has("frame-ancestors"))) return { status: "passed" };
  const xfo = (header(ctx, "x-frame-options") ?? "").trim().toLowerCase();
  if (xfo === "deny" || xfo === "sameorigin") return { status: "passed" };
  return finding(
    "header-framing",
    "framing-missing",
    "medium",
    "Page can be framed by any site (clickjacking)",
    "Add frame-ancestors 'self' to your CSP, or send X-Frame-Options: DENY.",
  );
}

export function nosniffCheck(ctx: ScanContext): CheckOutcome {
  const value = (header(ctx, "x-content-type-options") ?? "").trim().toLowerCase();
  if (value === "nosniff") return { status: "passed" };
  return finding(
    "header-nosniff",
    "nosniff-missing",
    "low",
    "No X-Content-Type-Options: nosniff header",
    "Send X-Content-Type-Options: nosniff on every response.",
  );
}

export function referrerPolicyCheck(ctx: ScanContext): CheckOutcome {
  const value = header(ctx, "referrer-policy");
  if (!value || !value.trim()) {
    return finding(
      "header-referrer-policy",
      "referrer-missing",
      "low",
      "No Referrer-Policy header",
      "Send Referrer-Policy: strict-origin-when-cross-origin.",
    );
  }
  // The last valid token wins in browsers.
  const tokens = value
    .toLowerCase()
    .split(",")
    .map((t) => t.trim());
  if (tokens[tokens.length - 1] === "unsafe-url") {
    return finding(
      "header-referrer-policy",
      "referrer-unsafe-url",
      "low",
      "Referrer-Policy is unsafe-url",
      "Send Referrer-Policy: strict-origin-when-cross-origin.",
      value,
    );
  }
  return { status: "passed" };
}
