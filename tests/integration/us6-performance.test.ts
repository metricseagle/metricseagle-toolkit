// T053: spec US6 scenarios 1-2.
import { describe, expect, it } from "vitest";
import {
  clean,
  gzipHeavy,
  slowHeavy,
  slowishMedium,
  weightExactly,
} from "../fixtures/sites/index.js";
import { check, rules, scanSite, site } from "./helpers.js";

describe("US6: response time and page weight", () => {
  it("slow and heavy is medium for both", async () => {
    const r = await scanSite(await site(slowHeavy));
    expect(rules(r, "ttfb")).toEqual(["ttfb-slow:medium"]);
    expect(rules(r, "page-weight")).toEqual(["page-heavy:medium"]);
    const m = check(r, "page-weight").measured!;
    expect(Object.keys(m).sort()).toEqual(["bytes", "htmlBytes", "scriptBytes", "scriptsCounted"]);
    expect(m.scriptsCounted).toBe(2);
  });

  it("1 s and 1.5 MB are low", async () => {
    const r = await scanSite(await site(slowishMedium));
    expect(rules(r, "ttfb")).toEqual(["ttfb-slow:low"]);
    expect(rules(r, "page-weight")).toEqual(["page-heavy:low"]);
  });

  it("a fast small site passes and still shows its values", async () => {
    const r = await scanSite(await site(clean));
    expect(check(r, "ttfb").status).toBe("passed");
    expect(typeof check(r, "ttfb").measured!.ms).toBe("number");
  });

  it("boundary: exactly 1,000,000 bytes passes, 1,000,001 is low", async () => {
    expect(check(await scanSite(await site(weightExactly(1_000_000))), "page-weight").status).toBe(
      "passed",
    );
    expect(rules(await scanSite(await site(weightExactly(1_000_001))), "page-weight")).toEqual([
      "page-heavy:low",
    ]);
  });

  it("counts compressed bytes on the wire", async () => {
    const r = await scanSite(await site(gzipHeavy));
    expect(check(r, "page-weight").status).toBe("passed");
    expect(check(r, "page-weight").measured!.scriptBytes as number).toBeLessThan(100_000);
  });
});
