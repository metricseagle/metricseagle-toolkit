// Research R8. Full secret values live only in this module's local variables; findings carry
// masked evidence (FR-010).
import type { CheckOutcome, Finding, JsSource, Location, ScanContext, Severity } from "../types.js";

interface Rule {
  rule: string;
  severity: Severity;
  pattern: RegExp;
  /** Length of the fixed prefix that the placeholder filter ignores. */
  prefix: (match: string) => number;
  title: (match: string) => string;
  fix: string;
  /** JWT rules decide by payload, not by the placeholder filter. */
  jwt?: "service_role";
}

const prefixUpTo = (sep: string, n: number) => (m: string) => {
  let idx = -1;
  for (let i = 0; i < n; i++) idx = m.indexOf(sep, idx + 1);
  return idx < 0 ? 0 : idx + 1;
};

export const RULES: Rule[] = [
  {
    rule: "openai-api-key",
    severity: "critical",
    pattern: /\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,}|\bsk-[A-Za-z0-9]{48}(?![A-Za-z0-9])/g,
    prefix: (m) => (/^sk-(proj|svcacct|admin)-/.test(m) ? m.indexOf("-", 3) + 1 : 3),
    title: () => "OpenAI API key in client JavaScript",
    fix: "Rotate this key in the OpenAI dashboard now, then call OpenAI only from your server.",
  },
  {
    rule: "anthropic-api-key",
    severity: "critical",
    pattern: /\bsk-ant-(?:api|admin)\d{2}-[A-Za-z0-9_-]{80,}/g,
    prefix: prefixUpTo("-", 3),
    title: () => "Anthropic API key in client JavaScript",
    fix: "Rotate this key in the Anthropic Console now, then call the API only from your server.",
  },
  {
    rule: "stripe-live-secret",
    severity: "critical",
    pattern: /\b(?:sk|rk)_live_[A-Za-z0-9]{24,}/g,
    prefix: () => 8,
    title: (m) =>
      m.startsWith("rk_")
        ? "Stripe live restricted key in client JavaScript"
        : "Stripe live secret key in client JavaScript",
    fix: "Rotate this key in the Stripe dashboard now, then move it to a server-only environment variable.",
  },
  {
    rule: "stripe-test-secret",
    severity: "high",
    pattern: /\b(?:sk|rk)_test_[A-Za-z0-9]{24,}/g,
    prefix: () => 8,
    title: () => "Stripe test secret key in client JavaScript",
    fix: "Rotate this test key in the Stripe dashboard and keep secret keys on the server, even in test mode.",
  },
  {
    rule: "supabase-service-role",
    severity: "critical",
    pattern: /\bsb_secret_[A-Za-z0-9_-]{20,}/g,
    prefix: () => 10,
    title: () => "Supabase secret key in client JavaScript",
    fix: "Rotate this secret key in Supabase and never ship it to the browser; use the publishable key client-side.",
  },
  {
    rule: "supabase-service-role",
    severity: "critical",
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
    prefix: () => 0,
    title: () => "Supabase service_role key in client JavaScript",
    fix: "Rotate the service_role key in Supabase and never ship it to the browser; use the anon key client-side.",
    jwt: "service_role",
  },
];

const AWS_ID = /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g;
const AWS_SECRET_KEYWORD = /secret_?access_?key|secretaccesskey|aws_?secret|secret/gi;
const AWS_SECRET = /(?<![A-Za-z0-9/+])[A-Za-z0-9/+]{40}(?![A-Za-z0-9/+=])/;
const SUPABASE_URL = /https:\/\/[a-z0-9]{20}\.supabase\.co\b/;
const SB_PUBLISHABLE = /\bsb_publishable_[A-Za-z0-9_-]{20,}/;
const JWT = /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;

const PLACEHOLDER_WORDS = /your|example|placeholder|dummy|fake|test1234|redacted|changeme/i;

export function shannonEntropy(s: string): number {
  if (!s) return 0;
  const counts = new Map<string, number>();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let h = 0;
  for (const c of counts.values()) {
    const p = c / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

/** Research R8 placeholder filter, applied to the part after the fixed prefix. */
export function isPlaceholder(body: string): boolean {
  if (body.length === 0) return true;
  if (/x{6,}/i.test(body) || /0{8,}/.test(body)) return true;
  if (PLACEHOLDER_WORDS.test(body)) return true;
  if (/^(.)\1*$/.test(body)) return true;
  return shannonEntropy(body) < 3.0;
}

/** FR-010: `first4…last4`; values under 16 characters show only the first 4. */
export function mask(value: string): string {
  if (value.length < 16) return `${value.slice(0, 4)}…`;
  return `${value.slice(0, 4)}…${value.slice(-4)}`;
}

export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const json = Buffer.from(part, "base64url").toString("utf8");
    const value: unknown = JSON.parse(json);
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function isSupabaseJwt(payload: Record<string, unknown> | null, role: string): boolean {
  if (!payload) return false;
  const iss = typeof payload.iss === "string" ? payload.iss.toLowerCase() : "";
  return payload.role === role && iss.includes("supabase");
}

function locate(src: JsSource, offset: number): Location {
  let line = 0;
  let lastNl = -1;
  for (let i = src.text.indexOf("\n"); i >= 0 && i < offset; i = src.text.indexOf("\n", i + 1)) {
    line++;
    lastNl = i;
  }
  return {
    url: src.url,
    line: src.startLine + line,
    column: offset - lastNl,
    originalSource: src.originalSource,
  };
}

function sameLocation(a: Location, b: Location): boolean {
  return (
    a.url === b.url &&
    a.line === b.line &&
    a.column === b.column &&
    a.originalSource === b.originalSource
  );
}

export interface SecretsAnalysis {
  findings: Finding[];
  supabaseUrl: boolean;
  supabasePublicKey: boolean;
}

/** Scan every JavaScript source once; findings are deduplicated by exact value. */
export function analyzeSecrets(sources: JsSource[]): SecretsAnalysis {
  // value -> finding (the value never leaves this function)
  const byValue = new Map<string, Finding>();
  let supabaseUrl = false;
  let supabasePublicKey = false;

  const add = (value: string, base: Omit<Finding, "evidence" | "locations">, loc: Location) => {
    const existing = byValue.get(value);
    if (existing) {
      if (!existing.locations.some((l) => sameLocation(l, loc))) existing.locations.push(loc);
      return;
    }
    byValue.set(value, { ...base, evidence: mask(value), locations: [loc] });
  };

  for (const src of sources) {
    const text = src.text;
    if (SUPABASE_URL.test(text)) supabaseUrl = true;
    if (SB_PUBLISHABLE.test(text)) supabasePublicKey = true;

    for (const rule of RULES) {
      for (const m of text.matchAll(rule.pattern)) {
        const value = m[0];
        if (rule.jwt) {
          const payload = decodeJwtPayload(value);
          if (isSupabaseJwt(payload, "anon")) supabasePublicKey = true;
          if (!isSupabaseJwt(payload, rule.jwt)) continue;
        } else if (isPlaceholder(value.slice(rule.prefix(value)))) {
          continue;
        }
        add(
          value,
          {
            check: "secrets",
            rule: rule.rule,
            severity: rule.severity,
            title: rule.title(value),
            fix: rule.fix,
          },
          locate(src, m.index ?? 0),
        );
      }
    }
    // JWTs that are not caught by a rule may still be anon keys.
    for (const m of text.matchAll(JWT)) {
      if (isSupabaseJwt(decodeJwtPayload(m[0]), "anon")) supabasePublicKey = true;
    }

    // AWS: an ID alone is high; an ID with a secret after a keyword in the same file is critical.
    const secrets: string[] = [];
    for (const k of text.matchAll(AWS_SECRET_KEYWORD)) {
      const start = (k.index ?? 0) + k[0].length;
      const window = text.slice(start, start + 300);
      const s = AWS_SECRET.exec(window);
      if (s && !isPlaceholder(s[0]) && /[a-z]/.test(s[0]) && /[A-Z]/.test(s[0])) {
        secrets.push(s[0]);
      }
    }
    for (const m of text.matchAll(AWS_ID)) {
      const id = m[0];
      if (isPlaceholder(id.slice(4))) continue;
      const loc = locate(src, m.index ?? 0);
      const paired = secrets.length > 0;
      const existing = byValue.get(id);
      if (paired && existing && existing.rule === "aws-access-key-id") {
        // Upgrade: the pair replaces the high finding for that ID.
        existing.rule = "aws-access-key-pair";
        existing.severity = "critical";
        existing.title = "AWS access key and secret in client JavaScript";
        existing.fix = "Rotate this access key in AWS IAM now, then move AWS calls to your server.";
      }
      add(
        id,
        paired
          ? {
              check: "secrets",
              rule: "aws-access-key-pair",
              severity: "critical",
              title: "AWS access key and secret in client JavaScript",
              fix: "Rotate this access key in AWS IAM now, then move AWS calls to your server.",
            }
          : {
              check: "secrets",
              rule: "aws-access-key-id",
              severity: "high",
              title: "AWS access key ID in client JavaScript",
              fix: "Rotate this access key in AWS IAM and use short-lived, server-side credentials instead.",
            },
        loc,
      );
    }
  }

  return { findings: [...byValue.values()], supabaseUrl, supabasePublicKey };
}

const cache = new WeakMap<ScanContext, SecretsAnalysis>();

export function secretsFor(ctx: ScanContext): SecretsAnalysis {
  let result = cache.get(ctx);
  if (!result) {
    result = analyzeSecrets(ctx.js);
    cache.set(ctx, result);
  }
  return result;
}

export function secretsCheck(ctx: ScanContext): CheckOutcome {
  const { findings } = secretsFor(ctx);
  return findings.length > 0 ? { status: "failed", findings } : { status: "passed" };
}
