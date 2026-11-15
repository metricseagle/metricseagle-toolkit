// T057: SC-004, FR-006, FR-007, FR-009. Every request is one the spec allows, and no more
// than 4 are open at once.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import * as sites from "../fixtures/sites/index.js";
import type { SiteDef } from "../fixtures/server.js";
import { parseJson, scanCli, site, useE2e } from "./setup.js";

useE2e();

const FIXTURES: Array<[string, SiteDef, string]> = [
  ["leaky", sites.leaky, "/"],
  ["placeholders", sites.placeholders, "/"],
  ["supabase-anon", sites.supabaseAnon, "/"],
  ["clean", sites.clean, "/"],
  ["bare", sites.bare, "/"],
  ["maps", sites.maps, "/"],
  ["edge", sites.edge, "/"],
  ["offsite-redirect", sites.offsiteRedirect, "/"],
  ["many-scripts", sites.manyScripts(), "/"],
];

const FORBIDDEN = [
  /^\/robots\.txt/,
  /^\/\.env/,
  /^\/\.git\//,
  /^\/f\.js\.map/,
  /^\/e\.js\.map/,
  /^\/sitemap/,
];

describe("request log guarantee", () => {
  it.each(FIXTURES)(
    "%s: only allowed requests, matching the JSON log",
    async (_name, def, path) => {
      const s = await site(def);
      const r = await scanCli(s, path, ["--json"]);
      const doc = parseJson(r);
      const allowed = new Set(["page", "redirect", "http-check", "script", "import", "source-map"]);

      for (const q of doc.requests) {
        expect(allowed.has(q.purpose)).toBe(true);
        expect(["GET", "HEAD"]).toContain(q.method);
        expect(new URL(q.url).hostname).toBe(s.host);
      }
      // The server saw exactly what the CLI says it requested.
      const fromCli = doc.requests.map((q: { url: string }) => {
        const u = new URL(q.url);
        return `${u.protocol.replace(":", "")} ${u.pathname}${u.search}`;
      });
      const fromServer = s.requests.map((q) => `${q.scheme} ${q.path}`);
      expect([...fromServer].sort()).toEqual([...fromCli].sort());

      for (const q of s.requests) {
        expect(q.host.split(":")[0]).toBe(s.host);
        expect(q.hasCookie || q.hasAuthorization || q.hasBody).toBe(false);
        for (const f of FORBIDDEN) expect(q.path).not.toMatch(f);
      }
    },
  );

  it.each([
    ["typical", sites.typical],
    ["many-scripts", sites.manyScripts(200)],
  ])("%s: at most 4 requests open at the same time", async (_name, def) => {
    const s = await site(def);
    const log = join(mkdtempSync(join(tmpdir(), "me-inflight-")), "peak.txt");
    await scanCli(s, "/", ["--json"], {
      NODE_OPTIONS: `--require ${resolve(import.meta.dirname, "inflight-recorder.cjs")}`,
      METRICSEAGLE_TEST_INFLIGHT_LOG: log,
    });
    const peak = Number(readFileSync(log, "utf8"));
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(4);
  });
});
