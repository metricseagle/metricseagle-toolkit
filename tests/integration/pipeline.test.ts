// T018: redirects, origin, unreachable pages, check list.
import { describe, expect, it } from "vitest";
import { scan } from "../../src/scan/scanner.js";
import { CHECK_ORDER } from "../../src/scan/types.js";
import { clean, edge, offsiteRedirect } from "../fixtures/sites/index.js";
import { scanSite, site } from "./helpers.js";

describe("pipeline", () => {
  it("follows redirects within the domain; the final URL defines the origin", async () => {
    const s = await site(edge);
    const r = await scanSite(s, "/");
    expect(r.error).toBeNull();
    expect(r.finalUrl).toBe("https://shop.example.test/b");
    expect(r.origin).toBe("https://shop.example.test");
    expect(
      r.requests.filter((q) => q.purpose === "redirect").map((q) => new URL(q.url).pathname),
    ).toEqual(["/", "/a"]);
    expect(r.requests.find((q) => q.purpose === "page")!.url).toBe("https://shop.example.test/b");
  });

  it("stops at a redirect to another registrable domain with offsite-redirect", async () => {
    const s = await site(offsiteRedirect);
    const r = await scanSite(s, "/");
    expect(r.error?.code).toBe("offsite-redirect");
    expect(r.error?.message).toContain("login.other-provider.test");
    expect(r.requests.every((q) => new URL(q.url).hostname === "shop.example.test")).toBe(true);
    expect(s.requests.map((q) => q.path)).toEqual(["/", "/start"]);
  });

  it("stops after 5 redirects", async () => {
    const s = await site(edge);
    const r = await scanSite(s, "/loop");
    expect(
      r.requests.filter((q) => q.purpose === "redirect" || q.purpose === "page").length,
    ).toBeLessThanOrEqual(7);
    expect(r.error).toBeNull();
  });

  it("reports an unreachable page with error unreachable", async () => {
    const r = await scan("https://shop.example.test/", {
      connectTo: "shop.example.test:443:127.0.0.1:9,shop.example.test:80:127.0.0.1:9",
    });
    expect(r.error?.code).toBe("unreachable");
    expect(r.score).toBeNull();
  });

  it("returns every check exactly once, in check order (FR-019)", async () => {
    const s = await site(clean);
    const r = await scanSite(s);
    expect(r.checks.map((c) => c.id)).toEqual([...CHECK_ORDER]);
    for (const c of r.checks) {
      expect(["passed", "failed", "skipped"]).toContain(c.status);
      if (c.status === "skipped") expect(c.reason).toBeTruthy();
      expect(c.status === "failed").toBe(r.findings.some((f) => f.check === c.id));
    }
  });
});
