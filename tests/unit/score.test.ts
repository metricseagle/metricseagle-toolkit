// T029: FR-021, FR-022, ordering.
import { describe, expect, it } from "vitest";
import { computeScore, sortFindings } from "../../src/scan/score.js";
import type { Finding, Severity } from "../../src/scan/types.js";

const f = (severity: Severity, check: Finding["check"] = "secrets", url = "u"): Finding => ({
  check,
  rule: "r",
  severity,
  title: "t",
  fix: "Fix it.",
  evidence: null,
  locations: [{ url, line: 1, column: 1, originalSource: null }],
});

describe("computeScore", () => {
  it("is 100 with no findings and ignores info", () => {
    expect(computeScore([])).toBe(100);
    expect(computeScore([f("info"), f("info")])).toBe(100);
  });
  it("subtracts 30/15/7/3", () => {
    expect(computeScore([f("high"), f("medium"), f("low")])).toBe(75);
  });
  it("caps at 40 with any critical", () => {
    expect(computeScore([f("critical")])).toBe(40);
  });
  it("floors at 0", () => {
    expect(computeScore([f("critical"), f("critical"), f("critical"), f("critical")])).toBe(0);
  });
});

describe("sortFindings", () => {
  it("sorts by severity, then check order, then location", () => {
    const sorted = sortFindings([
      f("low", "header-nosniff"),
      f("critical", "tls-certificate"),
      f("critical", "secrets", "b"),
      f("medium", "header-csp"),
      f("critical", "secrets", "a"),
    ]);
    expect(sorted.map((x) => `${x.severity}:${x.check}:${x.locations[0]!.url}`)).toEqual([
      "critical:secrets:a",
      "critical:secrets:b",
      "critical:tls-certificate:u",
      "medium:header-csp:u",
      "low:header-nosniff:u",
    ]);
  });
});
