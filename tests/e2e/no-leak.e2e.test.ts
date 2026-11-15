// T058: SC-002. No full planted value in any output, in either mode.
import { describe, expect, it } from "vitest";
import { ALL_FAKE_VALUES } from "../fixtures/fake.js";
import { edge, leaky, maps } from "../fixtures/sites/index.js";
import { scanCli, site, useE2e } from "./setup.js";

useE2e();

describe("no full secret in any output", () => {
  it.each([
    ["leaky", leaky, "/"],
    ["maps", maps, "/"],
    ["edge gzip", edge, "/gz"],
  ] as const)("%s", async (_n, def, path) => {
    const s = await site(def);
    for (const extra of [[], ["--json"]]) {
      const r = await scanCli(s, path, extra);
      for (const v of ALL_FAKE_VALUES) {
        expect(r.stdout.includes(v), `stdout leaks ${v.slice(0, 6)}…`).toBe(false);
        expect(r.stderr.includes(v), `stderr leaks ${v.slice(0, 6)}…`).toBe(false);
      }
    }
  });
});
