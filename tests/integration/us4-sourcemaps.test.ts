// T043: spec US4 scenarios 1-4.
import { describe, expect, it } from "vitest";
import { manyMaps, maps } from "../fixtures/sites/index.js";
import { rules, scanSite, site } from "./helpers.js";

describe("US4: source maps", () => {
  it("reports referenced, reachable and inline maps once, and scans their sources", async () => {
    const s = await site(maps);
    const r = await scanSite(s);
    const sm = r.findings.filter((f) => f.check === "source-maps");
    expect(sm).toHaveLength(1);
    expect(sm[0]!.severity).toBe("high");
    expect(sm[0]!.locations.map((l) => new URL(l.url).pathname).sort()).toEqual([
      "/a.js.map",
      "/b.js.map",
      "/e.js",
    ]);

    const secret = r.findings.find((f) => f.rule === "stripe-live-secret")!;
    expect(secret.severity).toBe("critical");
    expect(secret.locations[0]!.originalSource).toBe("src/pay.ts");
    expect(new URL(secret.locations[0]!.url).pathname).toBe("/a.js.map");
  });

  it("never requests a map that no script references", async () => {
    const s = await site(maps);
    await scanSite(s);
    const paths = s.requests.map((q) => q.path);
    expect(paths).not.toContain("/f.js.map");
    expect(paths).not.toContain("/e.js.map");
    expect(paths.filter((p) => p.endsWith(".map")).sort()).toEqual([
      "/a.js.map",
      "/b.js.map",
      "/c.js.map",
      "/d.js.map",
    ]);
  });

  it("fetches at most 10 maps and marks the scan partial", async () => {
    const s = await site(manyMaps);
    const r = await scanSite(s);
    expect(s.requests.filter((q) => q.path.endsWith(".map"))).toHaveLength(10);
    expect(r.partial).toBe(true);
    expect(rules(r, "source-maps")).toEqual(["public-source-maps:high"]);
  });
});
