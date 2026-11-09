// T060: FR-005. The CLI connects only to the scanned site.
import { mkdtempSync, readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { clean, leaky, supabaseAnon } from "../fixtures/sites/index.js";
import { scanCli, site, useE2e } from "./setup.js";

useE2e();

const RECORDER = resolve(import.meta.dirname, "connect-recorder.cjs");

describe("no telemetry", () => {
  it.each([
    ["clean", clean],
    ["leaky", leaky],
    ["supabase-anon", supabaseAnon],
  ] as const)("%s: every connection goes to the fixture's own ports", async (_n, def) => {
    const s = await site(def);
    for (const extra of [[], ["--json"]]) {
      const log = join(mkdtempSync(join(tmpdir(), "me-connect-")), "connections.log");
      await scanCli(s, "/", extra, {
        NODE_OPTIONS: `--require ${RECORDER}`,
        METRICSEAGLE_TEST_CONNECT_LOG: log,
      });
      const lines = readFileSync(log, "utf8").trim().split("\n").filter(Boolean);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        const [kind, host, port] = line.split(" ");
        expect(kind).not.toBe("dns");
        expect(host).toBe("127.0.0.1");
        expect(s.ports).toContain(Number(port));
      }
    }
  });

  it("src/ names metricseagle.com only in the closing line and the user agent", () => {
    const root = resolve(import.meta.dirname, "../../src");
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? walk(p) : [p];
      });
    const hits = walk(root).filter((p) => readFileSync(p, "utf8").includes("metricseagle.com"));
    const rel = hits.map((p) => p.slice(root.length + 1)).sort();
    expect(rel.every((p) => p.startsWith("report/") || p === "scan/http-client.ts")).toBe(true);
  });
});
