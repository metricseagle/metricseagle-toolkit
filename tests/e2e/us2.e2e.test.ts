// T031: spec US2 scenarios 1-4.
import { describe, expect, it } from "vitest";
import { CLOSING_LINE, NOTICE } from "../../src/report/constants.js";
import { clean, leaky } from "../fixtures/sites/index.js";
import { scanCli, site, useE2e } from "./setup.js";

useE2e();

const stripTimings = (s: string) =>
  s
    .split("\n")
    .filter((l) => !l.startsWith("Time "))
    .join("\n")
    .replace(/\d+ ms/g, "N ms");

describe("US2: score and ranked report", () => {
  it("prints the notice first on stderr, before the first request reaches the site", async () => {
    const s = await site(clean);
    const r = await scanCli(s);
    expect(r.stderr.split("\n")[0]).toBe(NOTICE);
    expect(r.firstStderrAt).not.toBeNull();
    expect(r.firstStderrAt!).toBeLessThanOrEqual(s.requests[0]!.at);
  });

  it("a clean site scores 100 and still ends with the closing line", async () => {
    const r = await scanCli(await site(clean));
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("Score 100/100");
    expect(r.stdout).toContain("No findings.");
    expect(r.stdout.trimEnd().split("\n").at(-1)).toBe(CLOSING_LINE);
    expect(r.stdout.includes("\x1b[")).toBe(false);
  });

  it("gives the same report twice for the same site, timings aside (FR-023)", async () => {
    const s = await site(leaky);
    const a = await scanCli(s);
    const b = await scanCli(s);
    expect(stripTimings(a.stdout)).toBe(stripTimings(b.stdout));
  });
});
