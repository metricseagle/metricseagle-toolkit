// T016: run the packed and installed CLI as a child process.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { installPacked } from "../../scripts/install-packed.mjs";

let installed: string | null = null;

/**
 * The packed tarball, installed into a temp prefix. CI installs it on Node 24 before switching
 * to the matrix Node and passes the path in METRICSEAGLE_E2E_CLI; locally it is installed here.
 * `pnpm test:e2e` builds first.
 */
export function installPackedCli(): string {
  if (installed) return installed;
  const preinstalled = process.env.METRICSEAGLE_E2E_CLI;
  installed = preinstalled && existsSync(preinstalled) ? preinstalled : installPacked();
  return installed;
}

export interface CliResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  durationMs: number;
  /** Epoch ms when the first stderr byte arrived. */
  firstStderrAt: number | null;
}

export interface RunOptions {
  connectTo?: string;
  caFile?: string;
  env?: Record<string, string | undefined>;
}

export function runCli(args: string[], opts: RunOptions = {}): Promise<CliResult> {
  const cli = installPackedCli();
  const env: Record<string, string | undefined> = { ...process.env, ...opts.env };
  delete env.NO_COLOR;
  delete env.METRICSEAGLE_SCAN_CONNECT_TO;
  if (opts.connectTo) env.METRICSEAGLE_SCAN_CONNECT_TO = opts.connectTo;
  if (opts.caFile) env.NODE_EXTRA_CA_CERTS = opts.caFile;
  Object.assign(env, opts.env);

  return new Promise((resolvePromise, reject) => {
    const started = performance.now();
    // process.execPath: the Node version under test, not whatever `node` is first on PATH.
    const child = spawn(process.execPath, [cli, ...args], {
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let firstStderrAt: number | null = null;
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => {
      firstStderrAt ??= Date.now();
      stderr += d.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) =>
      resolvePromise({
        stdout,
        stderr,
        exitCode: code,
        durationMs: Math.round(performance.now() - started),
        firstStderrAt,
      }),
    );
  });
}
