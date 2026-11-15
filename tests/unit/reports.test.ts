// T030 (human report) and T047 (JSON contract).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { renderHuman, colorEnabled } from "../../src/report/human.js";
import { errorDocument, renderJson } from "../../src/report/json.js";
import { CLOSING_LINE, PRODUCTION_CHECK_URL } from "../../src/report/constants.js";
import { CHECK_ORDER, type Scan } from "../../src/scan/types.js";
import { VERSION } from "../../src/version.js";

const schema = JSON.parse(
  readFileSync(
    new URL("../../specs/002-scan-command/contracts/scan-report.schema.json", import.meta.url),
    "utf8",
  ),
);
const ajv = new Ajv2020.default({ allErrors: true, strict: false });
addFormats.default(ajv);
export const validate = ajv.compile(schema);

function sampleScan(over: Partial<Scan> = {}): Scan {
  return {
    requestedUrl: "https://shop.example.test/",
    finalUrl: "https://shop.example.test/",
    origin: "https://shop.example.test",
    local: false,
    startedAt: "2026-11-09T10:00:00.000Z",
    durationMs: 4200,
    partial: false,
    partialReasons: [],
    score: 31,
    findings: [
      {
        check: "secrets",
        rule: "stripe-live-secret",
        severity: "critical",
        title: "Stripe live secret key in client JavaScript",
        fix: "Rotate this key in the Stripe dashboard now, then move it to a server-only environment variable.",
        evidence: "sk_l…9xQa",
        locations: [
          {
            url: "https://shop.example.test/assets/index.js",
            line: 1,
            column: 20431,
            originalSource: null,
          },
        ],
      },
      {
        check: "header-csp",
        rule: "csp-missing",
        severity: "medium",
        title: "No Content-Security-Policy header",
        fix: "Add a Content-Security-Policy header that limits scripts to your own origin.",
        evidence: null,
        locations: [],
      },
    ],
    checks: CHECK_ORDER.map((id) => ({
      id,
      status:
        id === "secrets" || id === "header-csp"
          ? "failed"
          : id === "header-hsts"
            ? "skipped"
            : "passed",
      reason: id === "header-hsts" ? "local target" : null,
      measured:
        id === "ttfb"
          ? { ms: 312 }
          : id === "page-weight"
            ? { bytes: 812_000 }
            : id === "tls-certificate"
              ? { daysToExpiry: 71 }
              : null,
    })),
    requests: [
      {
        url: "https://shop.example.test/",
        method: "GET",
        purpose: "page",
        status: 200,
        wireBytes: 1000,
        ttfbMs: 312,
        truncated: false,
        error: null,
      },
    ],
    skippedResources: [{ url: "https://js.stripe.com/v3/", reason: "other origin" }],
    error: null,
    ...over,
  };
}

describe("human report (contracts/cli.md)", () => {
  const text = renderHuman(sampleScan(), { color: false });
  const lines = text.trimEnd().split("\n");

  it("has the sections in contract order", () => {
    expect(lines[0]).toBe(
      "metricseagle scan  https://shop.example.test/  →  https://shop.example.test/",
    );
    expect(lines[1]).toBe("Score 31/100");
    const idx = (prefix: string) => lines.findIndex((l) => l.startsWith(prefix));
    expect(idx("CRITICAL")).toBeLessThan(idx("MEDIUM"));
    expect(idx("MEDIUM")).toBeLessThan(idx("Passed"));
    expect(idx("Passed")).toBeLessThan(idx("Skipped"));
    expect(idx("Skipped")).toBeLessThan(idx("Time"));
    expect(lines[lines.length - 1]).toBe(CLOSING_LINE);
  });

  it("shows fix and masked evidence with location under each finding", () => {
    const i = lines.findIndex((l) => l.startsWith("CRITICAL"));
    expect(lines[i + 1]!.trim()).toMatch(/^Rotate this key/);
    expect(lines[i + 2]!.trim()).toBe("sk_l…9xQa  at /assets/index.js:1:20431");
  });

  it("shows measured values, skip reasons and third-party URLs", () => {
    expect(text).toContain("tls-certificate (expires in 71 days)");
    expect(text).toContain("header-hsts (local target)");
    expect(text).toContain("https://js.stripe.com/v3/ (other origin)");
    expect(text).toMatch(/Time {5}4\.2 s {3}TTFB 312 ms {3}Weight 812 KB \(HTML \+ same-origin JS/);
  });

  it("labels partial scans", () => {
    const partial = renderHuman(
      sampleScan({ partial: true, partialReasons: ["time budget reached"] }),
      { color: false },
    );
    expect(partial).toContain("Score 31/100  (partial: time budget reached)");
  });

  it("uses colour only on a TTY without NO_COLOR (FR-027)", () => {
    expect(text.includes("\x1b[")).toBe(false);
    expect(renderHuman(sampleScan(), { color: true }).includes("\x1b[")).toBe(true);
    expect(colorEnabled({ isTTY: false }, {})).toBe(false);
    expect(colorEnabled({ isTTY: true }, { NO_COLOR: "1" })).toBe(false);
    expect(colorEnabled({ isTTY: true }, {})).toBe(true);
  });
});

describe("JSON report (scan-report.schema.json)", () => {
  it("validates for a success, a partial and an error scan", () => {
    for (const s of [
      sampleScan(),
      sampleScan({ partial: true, partialReasons: ["time budget reached"] }),
      sampleScan({
        score: null,
        findings: [],
        checks: [],
        error: { code: "offsite-redirect", message: "x" },
      }),
    ]) {
      const doc = JSON.parse(renderJson(s));
      expect(validate(doc), JSON.stringify(validate.errors)).toBe(true);
    }
    const err = JSON.parse(errorDocument("", { code: "invalid-arguments", message: "bad" }));
    expect(validate(err), JSON.stringify(validate.errors)).toBe(true);
  });

  it("has formatVersion 1, the tool version and the Production check URL", () => {
    const doc = JSON.parse(renderJson(sampleScan()));
    expect(doc.formatVersion).toBe(1);
    expect(doc.tool).toEqual({ name: "metricseagle", version: VERSION });
    expect(doc.productionCheckUrl).toBe(PRODUCTION_CHECK_URL);
    expect(doc.counts).toEqual({ critical: 1, high: 0, medium: 1, low: 0, info: 0 });
  });

  it("is one line followed by a newline", () => {
    const out = renderJson(sampleScan());
    expect(out.endsWith("\n")).toBe(true);
    expect(out.trimEnd().includes("\n")).toBe(false);
  });
});
