// T059: SC-003, FR-029, FR-031.
import { describe, expect, it } from "vitest";
import { hang, manyScripts, typical } from "../fixtures/sites/index.js";
import { parseJson, scanCli, site, useE2e } from "./setup.js";

useE2e();

describe("time budget and limits", () => {
  it("a typical site (20 scripts, 5 MB, 50 ms latency) finishes well under 30 s", async () => {
    const r = await scanCli(await site(typical), "/", ["--json"]);
    const doc = parseJson(r);
    expect(doc.error).toBeNull();
    expect(doc.durationMs).toBeLessThan(30_000);
    expect(r.durationMs).toBeLessThan(32_000);
    expect(doc.requests.filter((q: { purpose: string }) => q.purpose === "script")).toHaveLength(
      20,
    );
  });

  it("a hanging site stops within the budget, is partial, and exits 0 or 1", async () => {
    const r = await scanCli(await site(hang), "/", ["--json"]);
    const doc = parseJson(r);
    expect(doc.durationMs).toBeLessThanOrEqual(30_000);
    expect(r.durationMs).toBeLessThan(32_000);
    expect(doc.partial).toBe(true);
    expect([0, 1]).toContain(r.exitCode);
    expect(
      doc.requests.filter((q: { error: string | null }) => q.error === "time budget").length,
    ).toBeGreaterThan(0);
  }, 60_000);

  it("60 referenced scripts: only 50 are fetched and the scan is partial", async () => {
    const r = await scanCli(await site(manyScripts()), "/", ["--json"]);
    const doc = parseJson(r);
    expect(doc.requests.filter((q: { purpose: string }) => q.purpose === "script")).toHaveLength(
      50,
    );
    expect(doc.partial).toBe(true);
  });
});
