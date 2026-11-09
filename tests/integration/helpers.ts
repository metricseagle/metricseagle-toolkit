import { afterAll } from "vitest";
import { scan, type ScanOptions } from "../../src/scan/scanner.js";
import type { Scan } from "../../src/scan/types.js";
import { testPki, type LeafName } from "../fixtures/certs.js";
import { startSite, type RunningSite, type SiteDef } from "../fixtures/server.js";

const running: RunningSite[] = [];
afterAll(async () => {
  await Promise.all(running.splice(0).map((s) => s.close()));
});

export async function site(def: SiteDef, tlsLeaf?: LeafName): Promise<RunningSite> {
  const s = await startSite(def, tlsLeaf ? { tlsLeaf } : {});
  running.push(s);
  return s;
}

/** Scan `path` on a running fixture through the connectTo mapping, trusting the test CA. */
export async function scanSite(
  s: RunningSite,
  path = "/",
  opts: Partial<ScanOptions> & { scheme?: "http" | "https" } = {},
): Promise<Scan> {
  const pki = await testPki();
  const scheme = opts.scheme ?? "https";
  return scan(`${scheme}://${s.host}${path}`, {
    connectTo: s.connectTo,
    ca: [pki.caCert],
    ...opts,
  });
}

export const check = (r: Scan, id: string) => r.checks.find((c) => c.id === id)!;
export const rules = (r: Scan, checkId?: string) =>
  r.findings.filter((f) => !checkId || f.check === checkId).map((f) => `${f.rule}:${f.severity}`);
