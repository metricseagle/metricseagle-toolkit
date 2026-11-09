#!/usr/bin/env node
// T016: pack the package and install the tarball into a temp prefix, offline from the pnpm
// store (falling back to one online install). Prints the path of the installed dist/cli.js.
//
// CI runs this on Node 24 (pnpm 11 needs Node >= 22.13), then runs the e2e suite on the matrix
// Node with METRICSEAGLE_E2E_CLI set to the printed path.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

/** @returns {string} absolute path of the installed CLI entry point */
export function installPacked() {
  const packDir = mkdtempSync(join(tmpdir(), "me-pack-"));
  execFileSync("npm", ["pack", "--silent", "--pack-destination", packDir], {
    cwd: ROOT,
    stdio: "pipe",
  });
  const tgz = readdirSync(packDir).find((f) => f.endsWith(".tgz"));
  if (!tgz) throw new Error("npm pack produced no tarball");
  const prefix = mkdtempSync(join(tmpdir(), "me-install-"));
  writeFileSync(
    join(prefix, "package.json"),
    JSON.stringify({ name: "e2e-consumer", private: true }),
  );
  /** @param {boolean} offline */
  const add = (offline) =>
    execFileSync(
      "pnpm",
      ["add", join(packDir, tgz), "--ignore-workspace", ...(offline ? ["--offline"] : [])],
      { cwd: prefix, stdio: "pipe" },
    );
  try {
    add(true);
  } catch {
    process.stderr.write(
      "[e2e] offline install of the packed tarball failed; falling back to one online install\n",
    );
    add(false);
  }
  return join(prefix, "node_modules", "metricseagle", "dist", "cli.js");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.stdout.write(`${installPacked()}\n`);
}
