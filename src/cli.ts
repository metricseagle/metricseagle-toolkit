#!/usr/bin/env node
// contracts/cli.md. Exit codes: 0 no critical finding, 1 critical finding, 2 could not run.
import { parseArgs } from "node:util";
import { runScan, type Io } from "./commands/scan.js";
import { errorDocument } from "./report/json.js";
import { CONNECT_TO_NOTE, NOTICE } from "./report/constants.js";
import { VERSION } from "./version.js";

const USAGE = `Usage:
  npx metricseagle scan <url> [--json]
  npx metricseagle --help | -h
  npx metricseagle --version | -v

Commands:
  scan <url>   Passive outside-in checks of a live site: leaked secret keys in client
               JavaScript, public source maps, security headers, HTTPS and TLS, response
               time and page weight. Fetches only the page and the same-origin scripts and
               source maps it references. Sends nothing to MetricsEagle.

Options:
  --json       Print one JSON document on stdout (for CI).
  -h, --help   Show this help.
  -v, --version
               Print the version.

Exit codes: 0 no critical finding, 1 at least one critical finding, 2 the scan could not run.
`;

export async function main(argv: string[], io: Io): Promise<number> {
  const wantsJson = argv.includes("--json");
  const usageError = (message: string): number => {
    if (wantsJson) {
      io.stdout.write(errorDocument(argv[1] ?? "", { code: "invalid-arguments", message }));
    }
    io.stderr.write(`${message}\n\n${USAGE}`);
    return 2;
  };

  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(argv);
  } catch (err) {
    return usageError((err as Error).message);
  }
  const { values, positionals } = parsed;

  if (values.version) {
    io.stdout.write(`${VERSION}\n`);
    return 0;
  }
  const [command, ...rest] = positionals;
  if (values.help || command === undefined) {
    if (command === undefined && !values.help) return usageError("No command given.");
    io.stdout.write(USAGE);
    return 0;
  }
  if (command !== "scan") return usageError(`Unknown command: ${command}`);
  if (rest.length === 0) return usageError("scan needs a URL.");
  if (rest.length > 1) return usageError("scan takes exactly one URL.");

  // FR-004: before any request, on every scan run.
  io.stderr.write(`${NOTICE}\n`);
  if (io.env.METRICSEAGLE_SCAN_CONNECT_TO) io.stderr.write(`${CONNECT_TO_NOTE}\n`);
  return runScan(rest[0]!, Boolean(values.json), io);
}

function parse(argv: string[]) {
  return parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
}

const io: Io = { stdout: process.stdout, stderr: process.stderr, env: process.env };
main(process.argv.slice(2), io).then(
  (code) => {
    process.exitCode = code;
  },
  () => {
    // FR-028: unexpected errors exit 2 without a stack trace that could hold fetched content.
    const wantsJson = process.argv.includes("--json");
    if (wantsJson) {
      process.stdout.write(
        errorDocument(process.argv[3] ?? "", { code: "internal", message: "Internal error." }),
      );
    }
    process.stderr.write("Error: internal error.\n");
    process.exitCode = 2;
  },
);
