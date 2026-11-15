// T022: spec US1 scenario 5, SC-002.
import { describe, expect, it } from "vitest";
import { ALL_FAKE_VALUES } from "../fixtures/fake.js";
import { leaky, placeholders } from "../fixtures/sites/index.js";
import { scanCli, site, useE2e } from "./setup.js";

useE2e();

describe("US1 through the packed CLI", () => {
  it("exits 1 on leaked keys and never prints a full key", async () => {
    const r = await scanCli(await site(leaky));
    expect(r.exitCode).toBe(1);
    expect(r.stdout).toContain("CRITICAL  Stripe live secret key in client JavaScript");
    for (const v of ALL_FAKE_VALUES) {
      expect(r.stdout).not.toContain(v);
      expect(r.stderr).not.toContain(v);
    }
  });

  it("exits 0 when only placeholders are present", async () => {
    const r = await scanCli(await site(placeholders));
    expect(r.exitCode).toBe(0);
    expect(r.stdout).not.toContain("in client JavaScript");
  });
});
