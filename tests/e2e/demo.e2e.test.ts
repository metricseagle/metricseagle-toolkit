// T061 (Constitution VI): scan the live demo app and compare with a reviewed expectation.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runCli } from "./harness.js";
import { useE2e, validateReport } from "./setup.js";

useE2e();

const url = process.env.DEMO_APP_URL;
const expected = JSON.parse(
  readFileSync(new URL("./demo-expected.json", import.meta.url), "utf8"),
) as {
  pending?: boolean;
  checks: Record<string, string>;
  rules: string[];
};

describe("demo app", () => {
  it("DEMO_APP_URL is set (required in CI)", () => {
    if (!process.env.CI && !url) return; // local runs without a demo app
    expect(url, "set the DEMO_APP_URL repository variable").toBeTruthy();
  });

  it.runIf(Boolean(url))("the report matches tests/e2e/demo-expected.json", async () => {
    const r = await runCli(["scan", url!, "--json"]);
    expect([0, 1]).toContain(r.exitCode);
    const doc = JSON.parse(r.stdout);
    expect(validateReport(doc), JSON.stringify(validateReport.errors)).toBe(true);
    const actual = {
      checks: Object.fromEntries(
        doc.checks.map((c: { id: string; status: string }) => [c.id, c.status]),
      ),
      rules: doc.findings
        .map((f: { rule: string; severity: string }) => `${f.rule}:${f.severity}`)
        .sort(),
    };
    expect(
      expected.pending,
      `fill demo-expected.json from this verified run:\n${JSON.stringify(actual, null, 2)}`,
    ).not.toBe(true);
    expect(actual).toEqual({ checks: expected.checks, rules: [...expected.rules].sort() });
  });
});
