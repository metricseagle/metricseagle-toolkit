// T056 and spec Edge Cases.
import { describe, expect, it } from "vitest";
import { edge, hang, manyScripts } from "../fixtures/sites/index.js";
import { check, rules, scanSite, site } from "./helpers.js";

describe("edge cases", () => {
  it("a 404 HTML page is high and the other checks still run", async () => {
    const s = await site(edge);
    const r = await scanSite(s, "/missing");
    expect(rules(r, "page-status")).toEqual(["page-error-status:high"]);
    expect(r.findings.find((f) => f.check === "page-status")!.title).toBe("Page returned 404");
    expect(check(r, "header-csp").status).toBe("passed");
    expect(s.requests.some((q) => q.path === "/app.js")).toBe(true);
    expect(rules(await scanSite(s, "/error"), "page-status")).toEqual(["page-error-status:high"]);
  });

  it("a JSON endpoint runs header and TLS checks and skips script checks", async () => {
    const r = await scanSite(await site(edge), "/api");
    for (const id of ["secrets", "source-maps", "supabase-rls"]) {
      expect(check(r, id)).toMatchObject({ status: "skipped", reason: "not an HTML page" });
    }
    expect(check(r, "tls-certificate").status).toBe("passed");
    expect(check(r, "header-csp").status).toBe("passed");
  });

  it("scans gzip and br bodies after decompression", async () => {
    const r = await scanSite(await site(edge), "/gz");
    expect(rules(r, "secrets")).toEqual(["stripe-live-secret:critical"]);
  });

  it("never sends cookies, authorization or bodies", async () => {
    const s = await site(edge);
    await scanSite(s, "/cookie");
    expect(s.requests.length).toBeGreaterThan(1);
    expect(s.requests.every((q) => !q.hasCookie && !q.hasAuthorization && !q.hasBody)).toBe(true);
    expect(s.requests.every((q) => q.method === "GET" || q.method === "HEAD")).toBe(true);
  });

  it("fetches at most 50 scripts and marks the scan partial", async () => {
    const s = await site(manyScripts());
    const r = await scanSite(s);
    expect(s.requests.filter((q) => q.path.startsWith("/s"))).toHaveLength(50);
    expect(r.partial).toBe(true);
    expect(r.skippedResources.filter((x) => x.reason.startsWith("limit"))).toHaveLength(10);
  });

  it("stops at the budget, reports what it has, and marks the rest skipped", async () => {
    const s = await site(hang);
    const started = Date.now();
    const r = await scanSite(s, "/", { budgetMs: 1500 });
    expect(Date.now() - started).toBeLessThan(4000);
    expect(r.error).toBeNull();
    expect(r.partial).toBe(true);
    expect(r.partialReasons).toContain("time budget reached");
    expect(r.skippedResources.some((x) => x.reason === "time budget")).toBe(true);
    expect(r.score).not.toBeNull();
  });
});
