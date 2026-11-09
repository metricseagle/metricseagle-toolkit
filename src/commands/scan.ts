import { scan, type ScanOptions } from "../scan/scanner.js";
import type { Scan } from "../scan/types.js";
import { colorEnabled, renderHuman } from "../report/human.js";
import { renderJson } from "../report/json.js";

export interface Io {
  stdout: NodeJS.WritableStream & { isTTY?: boolean };
  stderr: NodeJS.WritableStream & { isTTY?: boolean };
  env: NodeJS.ProcessEnv;
}

/** FR-028: 0 no critical finding, 1 at least one critical, 2 the scan could not run. */
export function exitCodeFor(result: Scan): 0 | 1 | 2 {
  if (result.error) return 2;
  return result.findings.some((f) => f.severity === "critical") ? 1 : 0;
}

export async function runScan(url: string, json: boolean, io: Io): Promise<0 | 1 | 2> {
  const progress = !json && Boolean(io.stderr.isTTY);
  const options: ScanOptions = {
    ...(io.env.METRICSEAGLE_SCAN_CONNECT_TO
      ? { connectTo: io.env.METRICSEAGLE_SCAN_CONNECT_TO }
      : {}),
    onStart: () => {
      if (progress) io.stderr.write(`Scanning ${url} …`);
    },
  };
  const result = await scan(url, options);
  if (progress) io.stderr.write("\r\x1b[K");

  if (json) {
    io.stdout.write(renderJson(result));
  } else if (result.error) {
    io.stderr.write(`Error: ${result.error.message}\n`);
  } else {
    io.stdout.write(renderHuman(result, { color: colorEnabled(io.stdout, io.env) }));
  }
  return exitCodeFor(result);
}
