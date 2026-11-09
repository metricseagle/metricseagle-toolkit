// Layout from contracts/cli.md, "Human report layout".
import type { CheckResult, Finding, Location, Scan, Severity } from "../scan/types.js";
import { CLOSING_LINE } from "./constants.js";

export interface HumanOptions {
  color: boolean;
}

const LABEL: Record<Severity, string> = {
  critical: "CRITICAL",
  high: "HIGH",
  medium: "MEDIUM",
  low: "LOW",
  info: "INFO",
};

const COLOR: Record<Severity, string> = {
  critical: "\x1b[1;31m",
  high: "\x1b[31m",
  medium: "\x1b[33m",
  low: "\x1b[36m",
  info: "\x1b[2m",
};

const INDENT = " ".repeat(10);

export function colorEnabled(stream: { isTTY?: boolean }, env: NodeJS.ProcessEnv): boolean {
  return Boolean(stream.isTTY) && env.NO_COLOR === undefined;
}

function shortUrl(url: string, origin: string | null): string {
  try {
    const u = new URL(url);
    if (origin && u.origin === origin) return `${u.pathname}${u.search}`;
  } catch {
    // keep as is
  }
  return url;
}

export function formatLocation(loc: Location, origin: string | null): string {
  const pos = loc.line !== null ? `:${loc.line}${loc.column !== null ? `:${loc.column}` : ""}` : "";
  const where = shortUrl(loc.url, origin);
  if (loc.originalSource) return `${where} (${loc.originalSource}${pos})`;
  return `${where}${pos}`;
}

function measuredText(c: CheckResult): string {
  const m = c.measured ?? {};
  switch (c.id) {
    case "tls-certificate":
      return typeof m.daysToExpiry === "number" ? `expires in ${m.daysToExpiry} days` : "";
    case "tls-protocol":
      return typeof m.protocol === "string" ? m.protocol : "";
    case "ttfb":
      return typeof m.ms === "number" ? `${m.ms} ms` : "";
    case "page-weight":
      return typeof m.bytes === "number" ? `${Math.round(m.bytes / 1000)} KB` : "";
    case "https-redirect":
      return m.http !== undefined ? String(m.http) : "";
    default:
      return "";
  }
}

function formatFinding(f: Finding, origin: string | null, color: boolean): string[] {
  const label = LABEL[f.severity].padEnd(10);
  const head = color ? `${COLOR[f.severity]}${label}\x1b[0m` : label;
  const lines = [`${head}${f.title}`, `${INDENT}${f.fix}`];
  const locs = f.locations.map((l) => formatLocation(l, origin));
  if (f.evidence && locs.length) lines.push(`${INDENT}${f.evidence}  at ${locs.join(", ")}`);
  else if (f.evidence) lines.push(`${INDENT}${f.evidence}`);
  else if (locs.length) lines.push(`${INDENT}${locs.join(", ")}`);
  return lines;
}

export function renderHuman(scan: Scan, opts: HumanOptions): string {
  const out: string[] = [];
  const origin = scan.origin;
  out.push(`metricseagle scan  ${scan.requestedUrl}  →  ${scan.finalUrl ?? "(no response)"}`);
  const partial = scan.partial ? `  (partial: ${scan.partialReasons.join("; ")})` : "";
  out.push(`Score ${scan.score ?? 0}/100${partial}`);
  out.push("");

  if (scan.findings.length === 0) out.push("No findings.");
  for (const f of scan.findings) out.push(...formatFinding(f, origin, opts.color));
  out.push("");

  const passed = scan.checks
    .filter((c) => c.status === "passed")
    .map((c) => {
      const m = measuredText(c);
      return m ? `${c.id} (${m})` : c.id;
    });
  out.push(`Passed   ${passed.length ? passed.join(", ") : "none"}`);

  const skipped = scan.checks
    .filter((c) => c.status === "skipped")
    .map((c) => `${c.id} (${c.reason ?? "skipped"})`);
  const notFetched = scan.skippedResources;
  const shown = notFetched.slice(0, 5).map((s) => `${shortUrl(s.url, origin)} (${s.reason})`);
  const more = notFetched.length > 5 ? [`+${notFetched.length - 5} more`] : [];
  const skippedParts = [...skipped];
  if (shown.length) skippedParts.push(`not fetched: ${[...shown, ...more].join(", ")}`);
  out.push(`Skipped  ${skippedParts.length ? skippedParts.join(", ") : "none"}`);

  const ttfb = scan.checks.find((c) => c.id === "ttfb")?.measured?.ms;
  const weight = scan.checks.find((c) => c.id === "page-weight")?.measured?.bytes;
  const time = [`Time     ${(scan.durationMs / 1000).toFixed(1)} s`];
  if (typeof ttfb === "number") time.push(`TTFB ${ttfb} ms`);
  if (typeof weight === "number") {
    time.push(
      `Weight ${Math.round(weight / 1000)} KB (HTML + same-origin JS; third-party scripts, images, fonts and styles not counted)`,
    );
  }
  out.push(time.join("   "));
  out.push("");
  out.push(CLOSING_LINE);
  return `${out.join("\n")}\n`;
}
