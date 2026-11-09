import { readFileSync } from "node:fs";
import { afterAll, beforeAll } from "vitest";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { testPki } from "../fixtures/certs.js";
import { startSite, type RunningSite, type SiteDef } from "../fixtures/server.js";
import type { LeafName } from "../fixtures/certs.js";
import { installPackedCli, runCli, type CliResult } from "./harness.js";

const schema = JSON.parse(
  readFileSync(
    new URL("../../specs/002-scan-command/contracts/scan-report.schema.json", import.meta.url),
    "utf8",
  ),
);
const ajv = new Ajv2020.default({ allErrors: true, strict: false });
addFormats.default(ajv);
export const validateReport = ajv.compile(schema);

const running: RunningSite[] = [];

export function useE2e(): void {
  beforeAll(() => {
    installPackedCli();
  }, 180_000);
  afterAll(async () => {
    await Promise.all(running.splice(0).map((s) => s.close()));
  });
}

export async function site(def: SiteDef, tlsLeaf?: LeafName): Promise<RunningSite> {
  const s = await startSite(def, tlsLeaf ? { tlsLeaf } : {});
  running.push(s);
  return s;
}

/** Scan a fixture through the packed CLI. */
export async function scanCli(
  s: RunningSite,
  path = "/",
  extra: string[] = [],
  env: Record<string, string | undefined> = {},
): Promise<CliResult> {
  const pki = await testPki();
  return runCli(["scan", `https://${s.host}${path}`, ...extra], {
    connectTo: s.connectTo,
    caFile: pki.caFile,
    env,
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- report fields are checked by the schema
export function parseJson(r: CliResult): any {
  return JSON.parse(r.stdout);
}
