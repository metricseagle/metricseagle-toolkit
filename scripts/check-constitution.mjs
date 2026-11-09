#!/usr/bin/env node
// T006 (spec 002): fails unless .specify/memory/constitution.md is byte-identical to the canonical
// copy in metricseagle/metricseagle-constitution (constitution Governance).
//
// Environment:
//   CONSTITUTION_READ_TOKEN   read-only fine-grained GitHub token (Contents: read on that
//                             one repo); a GitHub Actions secret in CI
//   CONSTITUTION_SOURCE_PATH  path of the file in the canonical repo (default constitution.md)
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const CANONICAL_REPO = "metricseagle/metricseagle-constitution";

/**
 * @param {{
 *   token: string,
 *   sourcePath?: string,
 *   localPath?: string,
 *   fetchImpl?: (url: string, init: { headers: Record<string, string> }) => Promise<Response>,
 * }} options
 * @returns {Promise<{ ok: boolean, message: string }>}
 */
export async function checkConstitution({
  token,
  sourcePath = "constitution.md",
  localPath = ".specify/memory/constitution.md",
  fetchImpl = fetch,
}) {
  if (!token) {
    return {
      ok: false,
      message: "CONSTITUTION_READ_TOKEN is not set; cannot read the canonical constitution.",
    };
  }
  const url = `https://api.github.com/repos/${CANONICAL_REPO}/contents/${sourcePath}`;
  const response = await fetchImpl(url, {
    headers: {
      Accept: "application/vnd.github.raw",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "metricseagle-toolkit-constitution-check",
    },
  });
  if (!response.ok) {
    return {
      ok: false,
      message: `Could not read ${CANONICAL_REPO}/${sourcePath}: HTTP ${response.status}.`,
    };
  }
  const canonical = Buffer.from(await response.arrayBuffer());
  const local = readFileSync(localPath);
  if (Buffer.compare(canonical, local) !== 0) {
    return {
      ok: false,
      message:
        `${localPath} differs from ${CANONICAL_REPO}/${sourcePath} ` +
        `(local ${local.length} bytes, canonical ${canonical.length} bytes). ` +
        "Mirror the canonical copy; amendments go through a PR to the canonical repo.",
    };
  }
  return {
    ok: true,
    message: `${localPath} matches ${CANONICAL_REPO}/${sourcePath}.`,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await checkConstitution({
    token: process.env.CONSTITUTION_READ_TOKEN ?? "",
    sourcePath: process.env.CONSTITUTION_SOURCE_PATH || "constitution.md",
  });
  (result.ok ? console.log : console.error)(result.message);
  process.exit(result.ok ? 0 : 1);
}
