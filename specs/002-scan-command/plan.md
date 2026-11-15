# Implementation Plan: `metricseagle scan <url>`

**Branch**: `002-scan-command` | **Date**: 2026-11-09 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/002-scan-command/spec.md`

## Summary

`scan` is the first command of the `metricseagle` npm package. It fetches one page and the same-origin JavaScript and source maps the page references, never anything else. It runs 14 fixed checks: secrets, TLS, the HTTPS redirect, page status, source maps, 5 headers, the Supabase RLS reminder, TTFB and page weight. It prints a score, ranked findings with a one-sentence fix each, and a link to the Production check, or one JSON document with `--json`. Exit code 1 means a critical finding; 2 means the scan could not run.

**Technical approach** (details in [research.md](./research.md)):
- **Requests**: a small HTTP client on `node:http`/`node:https` sees TLS details, wire sizes and every request (R2).
- **Parsing**: `htmlparser2` reads the HTML (R3) and `es-module-lexer` finds imports (R4).
- **Redirect boundary**: `tldts` decides when a redirect leaves the user's domain (R5).
- **Secrets**: a table of detection rules with a placeholder filter, masking values at creation (R8).
- **Time**: a 28-second budget for the whole scan, at most 4 requests at a time (R11).
- **Tests**: real HTTP and HTTPS fixture servers on loopback with certificates generated per run, plus an e2e test that runs the packed tarball through `npx` and one that scans the demo app (R12).

**Where the code goes**: the toolkit repository, `metricseagle/metricseagle-toolkit`, to be created. The name `metricseagle` is held by the pre-pivot project, so the constitution gets a PATCH amendment naming the toolkit repository (research R14). This plan and its spec were drafted in metricseagle-web because the toolkit repository is not checked out yet. They move there with the first toolkit commit, which becomes the source of truth (Constitution VI).

## Technical Context

**Language/Version**: TypeScript 6.0.3 compiled to ESM; runs on Node ≥ 20.19.0, tested on 20.19.0, 22 and 24 (R1, R14; changed from TypeScript 7.0.2 and Node ≥ 20 during implementation).

**Primary Dependencies**: 3 runtime dependencies, pinned exactly: `htmlparser2` 12.0.0, `es-module-lexer` 3.0.4 and `tldts` 7.4.19. Development only: `vitest` 4.1.12, `@peculiar/x509` 3.1.0 with `reflect-metadata` 0.2.2 (test certificates) and a JSON Schema validator for contract tests. Everything else uses Node built-ins: `http`, `https`, `tls`, `zlib`, `util.parseArgs`.

**Storage**: N/A. Nothing is written to disk (FR-011).

**Testing**: Vitest for unit and integration tests against loopback fixture servers. The e2e test runs the packed tarball with `npx` against those servers. A second e2e job scans the demo app (R12).

**Target Platform**: Node 20.19+ on macOS, Linux and Windows, and Linux CI runners.

**Project Type**: CLI, published as an npm package.

**Performance Goals**: a typical site (1 page, 20 scripts, 5 MB) scans in under 30 s, usually under 10 s on broadband. Install through `npx` takes a few seconds (3 small dependencies).

**Constraints**:
- **Requests**: GET or HEAD only, sent only to the target's origin and the plain-HTTP version of the same host. At most 4 requests at a time.
- **Timeouts**: 10 s per request, 28 s for the whole scan.
- **Fetch limits**: at most 50 scripts and 10 maps, 10 MB each.
- **Privacy**: no telemetry, no writes to disk, and full secret values never leave memory.

**Scale/Scope**: about 14 checks, 8 secret rules and 2 output modes. Roughly 1,500 lines of source and 1,500 lines of tests. The timebox is 5 working days.

No NEEDS CLARIFICATION items remain. One spec adjustment came out of research: FR-012 and FR-013 now also cover Supabase's newer `sb_secret_` and `sb_publishable_` keys (R8). They are the same risk under a new name, so the spec's intent is unchanged.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

Checked on 2026-11-09 against constitution **v1.1.2** (`.specify/memory/constitution.md`). This is a toolkit feature, so IV and V apply.

| Principle / section | Status | How this plan complies |
| --- | --- | --- |
| I. Customer data stays on customer infrastructure | ✅ Pass | No telemetry, update check, crash report or upload of any kind (FR-005). Results exist only in the user's terminal or CI log. The closing link is a static URL the user may open; the CLI never sends a request to it. |
| II. Every delivery is a reviewable diff | ✅ Pass | The CLI never changes the user's code or infrastructure. The package is an npm artifact that users pin to an exact version in CI. It downloads no code after install. Releases carry npm provenance and an SBOM (R14). |
| III. Read-only by default | ✅ Pass | It sends GET and HEAD only, with no bodies, credentials or replayed cookies (FR-007). It never probes third-party services or keys (FR-008). There is no write capability, so no flag is needed. |
| IV. Ten-minute zero-config happy path | ✅ Pass | `npx metricseagle scan <url>` needs no install or config and gives a result in under a minute (SC-006). It adds nothing to the toolkit's VPS happy path. |
| V. One stack done well | ✅ Pass | It checks from outside, so it works on any public site. Its stack-specific rules (Supabase) match the one supported stack, and no other stack gets dedicated rules. |
| VI. Spec-first, proven by tests | ✅ Pass | The spec has Given/When/Then for every story. The e2e test runs the packed tarball against fixture sites. A second e2e job scans the demo app, as required for product features. |
| VII. Zero inbound attack surface | ✅ Pass | No server is run in production. Fixture servers in tests bind to `127.0.0.1` inside the CI runner only. |
| VIII. Secrets only in approved stores | ✅ Pass | npm publishing uses trusted publishing (OIDC), so no npm token exists. Test certificates and keys are generated in memory per run, never committed. Planted "secrets" in fixtures are fake values in the documented formats. |
| Distribution and Supply Chain | ✅ Pass (by analogy) | No container images. The npm equivalents apply: provenance attestation, a CycloneDX SBOM per release and Renovate for dependency updates. |
| Development Workflow | ✅ Pass | The spec was approved on 2026-11-09. Commits use Conventional Commits. CI with unit, integration, e2e, demo e2e and constitution-sync jobs must be green before merge. No infrastructure is added. |

**Post-design re-check (after Phase 1)**: still passes. Two design details were reviewed against the principles:
- **`METRICSEAGLE_SCAN_CONNECT_TO`** changes only where an allowed request connects, never what is requested, and the CLI announces it on stderr (III, I).
- **Demo-app e2e** needs a deployed demo app. If it is not live when implementation starts, the job is added with the rest and must pass before merge, so the merge waits on the demo app rather than skipping the job (VI).

## Project Structure

### Documentation (this feature)

```text
specs/002-scan-command/
├── spec.md
├── plan.md              # This file
├── research.md          # Phase 0: R1–R14
├── data-model.md        # Phase 1: Scan, Check, Finding, Location, FetchedResource, scoring
├── quickstart.md        # Phase 1: run and validation guide, fixture list
├── contracts/
│   ├── cli.md           # Synopsis, streams, exit codes, report layout, env vars
│   └── scan-report.schema.json   # JSON output, formatVersion 1
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks; not created here)
```

### Source Code (`metricseagle-toolkit` repository root)

```text
package.json             # name "metricseagle", bin, engines >=20.19.0, exact pins
tsconfig.json
src/
├── cli.ts               # entry: parseArgs, notice, dispatch, exit codes
├── commands/
│   └── scan.ts          # wires core → reporters
├── scan/
│   ├── scanner.ts       # orchestration: page → assets → checks; budget, partial
│   ├── http-client.ts   # node:http(s), redirects, decompression, caps, timing, TLS info, request log
│   ├── queue.ts         # concurrency 4
│   ├── target.ts        # URL normalisation, local detection (R7), registrable domain (R5)
│   ├── html.ts          # htmlparser2 extraction (R3)
│   ├── imports.ts       # es-module-lexer one level (R4)
│   ├── sourcemaps.ts    # reference discovery, data: decoding, shape check (R9)
│   ├── checks/
│   │   ├── secrets.ts   # rule table, placeholder filter, JWT decode, masking (R8)
│   │   ├── tls.ts
│   │   ├── https-redirect.ts
│   │   ├── page-status.ts
│   │   ├── source-maps.ts
│   │   ├── headers.ts   # csp, hsts, framing, nosniff, referrer-policy (R10)
│   │   ├── supabase-rls.ts
│   │   └── performance.ts  # ttfb, page-weight
│   ├── score.ts         # FR-021/022, ordering
│   └── types.ts         # data-model shapes
└── report/
    ├── human.ts         # layout from contracts/cli.md, NO_COLOR/TTY
    └── json.ts          # schema v1

tests/
├── unit/                # detectors, placeholders, masking, headers, score, formatting
├── integration/         # scanner core vs fixture servers, one file per user story + edge cases
├── e2e/
│   ├── cli.e2e.test.ts  # npm pack → npx tarball, streams, exit codes, schema, request log, timing
│   ├── demo.e2e.test.ts
│   └── demo-expected.json
└── fixtures/
    ├── server.ts        # HTTP+HTTPS fixture server with request log
    ├── certs.ts         # @peculiar/x509 CA + leaves, generated per run
    └── sites/           # leaky, placeholders, supabase-anon, clean, bare, maps, tls-*, slow-heavy, typical, hang, offsite-redirect

.github/workflows/
├── ci.yml               # Node 20/22/24 × (lint, typecheck, unit, integration, e2e); demo e2e on Node 24
└── release.yml          # on tag: build, npm publish --provenance (OIDC), npm sbom → release asset
renovate.json
```

**Structure Decision**: a single package at the root of the toolkit repository. `src/scan/` holds a core with no terminal I/O, called by `commands/scan.ts`. The core is a library function, so integration tests run it in-process, and later commands (`audit`) can sit beside it under `commands/`. A monorepo is not needed until a second package exists.

## Timebox (5 working days)

| Day | Delivers | Proves |
| --- | --- | --- |
| 1 | Repo skeleton, CI matrix, HTTP client with request log and TLS info, target handling, fixture server and certificate generator | Request log and TLS details work on loopback |
| 2 | HTML, imports and source map discovery; secrets rules, placeholder filter, masking; Supabase RLS | US1, US4 integration tests green |
| 3 | Headers, TLS, HTTPS redirect, page status, TTFB, weight; scoring and ordering; budget and limits | US3, US6, edge-case tests green |
| 4 | Human and JSON reporters, CLI, exit codes; e2e through the packed tarball; schema validation | US2, US5, SC-002–SC-005 green |
| 5 | Demo-app e2e, release workflow (provenance, SBOM), README, first publish to reserve the name, manual checks (SC-006) | Release candidate |

**If the timebox runs short**, cut in this order. Each cut leaves the rest of the spec intact:
1. Import discovery one level deep (R4); HTML-listed scripts remain.
2. The TLS protocol-version check.
3. The weak-CSP sub-rule.

## Complexity Tracking

No constitution violations to justify.
