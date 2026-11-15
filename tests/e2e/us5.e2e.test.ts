// T048: spec US5 scenarios 1-4, SC-005, FR-003.
import { describe, expect, it } from "vitest";
import { NOTICE } from "../../src/report/constants.js";
import { VERSION } from "../../src/version.js";
import { bare, clean, leaky, offsiteRedirect } from "../fixtures/sites/index.js";
import { runCli } from "./harness.js";
import { parseJson, scanCli, site, useE2e, validateReport } from "./setup.js";

useE2e();

function expectOneJsonDoc(stdout: string) {
  expect(stdout.endsWith("\n")).toBe(true);
  expect(stdout.trimEnd().includes("\n")).toBe(false);
  const doc = JSON.parse(stdout);
  expect(validateReport(doc), JSON.stringify(validateReport.errors)).toBe(true);
  return doc;
}

describe("US5: --json and exit codes", () => {
  it("stdout holds exactly one schema-valid document; the notice goes to stderr", async () => {
    const r = await scanCli(await site(clean), "/", ["--json"]);
    const doc = expectOneJsonDoc(r.stdout);
    expect(r.stderr.split("\n")[0]).toBe(NOTICE);
    expect(doc.score).toBe(100);
    expect(r.exitCode).toBe(0);
  });

  it("exit codes: clean 0, critical 1, high-only 0", async () => {
    expect((await scanCli(await site(clean), "/", ["--json"])).exitCode).toBe(0);
    const leakyRun = await scanCli(await site(leaky), "/", ["--json"]);
    expect(leakyRun.exitCode).toBe(1);
    expect(expectOneJsonDoc(leakyRun.stdout).counts.critical).toBeGreaterThan(0);
    const bareRun = await scanCli(await site(bare), "/", ["--json"]);
    expect(parseJson(bareRun).counts.high).toBeGreaterThan(0);
    expect(bareRun.exitCode).toBe(0);
  });

  it("exits 2 with a JSON error for unreachable pages and off-domain redirects", async () => {
    const unreachable = await runCli(["scan", "https://shop.example.test/", "--json"], {
      connectTo: "shop.example.test:443:127.0.0.1:9",
    });
    expect(unreachable.exitCode).toBe(2);
    expect(expectOneJsonDoc(unreachable.stdout).error.code).toBe("unreachable");

    const offsite = await scanCli(await site(offsiteRedirect), "/", ["--json"]);
    expect(offsite.exitCode).toBe(2);
    expect(expectOneJsonDoc(offsite.stdout).error.code).toBe("offsite-redirect");
  });

  it.each([
    [["scan", "https://x.test/", "--foo", "--json"], "invalid-arguments"],
    [["scan", "--json"], "invalid-arguments"],
    [["scan", "a.test", "b.test", "--json"], "invalid-arguments"],
    [["frobnicate", "--json"], "invalid-arguments"],
    [["scan", "ftp://x", "--json"], "invalid-url"],
  ])("bad input %j exits 2 with error %s", async (args, code) => {
    const r = await runCli(args);
    expect(r.exitCode).toBe(2);
    expect(expectOneJsonDoc(r.stdout).error.code).toBe(code);
  });

  it("an unknown flag without --json prints usage on stderr and exits 2", async () => {
    const r = await runCli(["scan", "https://x.test/", "--foo"]);
    expect(r.exitCode).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("Usage:");
  });

  it("--help, -h and scan --help print usage and exit 0; --version and -v print the version", async () => {
    for (const args of [["--help"], ["-h"], ["scan", "--help"]]) {
      const r = await runCli(args);
      expect(r.exitCode).toBe(0);
      expect(r.stdout).toContain("Usage:");
      expect(r.stderr).not.toContain(NOTICE);
    }
    for (const args of [["--version"], ["-v"]]) {
      const r = await runCli(args);
      expect(r.exitCode).toBe(0);
      expect(r.stdout).toBe(`${VERSION}\n`);
    }
  });
});
