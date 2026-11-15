// contracts/scan-report.schema.json, formatVersion 1 (FR-030).
import type { Scan, ScanError } from "../scan/types.js";
import { countBySeverity } from "../scan/score.js";
import { PRODUCTION_CHECK_URL } from "./constants.js";
import { VERSION } from "../version.js";

export function toReport(scan: Scan): Record<string, unknown> {
  return {
    formatVersion: 1,
    tool: { name: "metricseagle", version: VERSION },
    requestedUrl: scan.requestedUrl,
    finalUrl: scan.finalUrl,
    startedAt: scan.startedAt,
    durationMs: scan.durationMs,
    partial: scan.partial,
    local: scan.local,
    score: scan.error ? null : scan.score,
    counts: countBySeverity(scan.findings),
    findings: scan.findings.map((f) => ({
      check: f.check,
      rule: f.rule,
      severity: f.severity,
      title: f.title,
      fix: f.fix,
      evidence: f.evidence,
      locations: f.locations.map((l) => ({
        url: l.url,
        line: l.line,
        column: l.column,
        originalSource: l.originalSource,
      })),
    })),
    checks: scan.checks.map((c) => ({
      id: c.id,
      status: c.status,
      reason: c.reason,
      measured: c.measured,
    })),
    requests: scan.requests.map((r) => ({
      url: r.url,
      method: r.method,
      purpose: r.purpose,
      status: r.status,
      wireBytes: r.wireBytes,
      ttfbMs: r.ttfbMs,
      truncated: r.truncated,
      error: r.error,
    })),
    productionCheckUrl: PRODUCTION_CHECK_URL,
    error: scan.error,
  };
}

export function renderJson(scan: Scan): string {
  return `${JSON.stringify(toReport(scan))}\n`;
}

/** A schema-valid document for errors that happen before a scan starts (bad arguments). */
export function errorDocument(requestedUrl: string, error: ScanError): string {
  return renderJson({
    requestedUrl,
    finalUrl: null,
    origin: null,
    local: false,
    startedAt: new Date().toISOString(),
    durationMs: 0,
    partial: false,
    partialReasons: [],
    score: null,
    findings: [],
    checks: [],
    requests: [],
    skippedResources: [],
    error,
  });
}
