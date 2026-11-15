---

description: "Task list for metricseagle scan <url>"
---

# Tasks: `metricseagle scan <url>`

**Input**: Design documents from `/specs/002-scan-command/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/cli.md](./contracts/cli.md), [contracts/scan-report.schema.json](./contracts/scan-report.schema.json), [quickstart.md](./quickstart.md)

**Tests**: included. Constitution VI requires an automated end-to-end test for every spec, and every user story in the spec has an Independent Test. Within each story, write the tests first and confirm they fail.

**Repository**: all paths are relative to the root of the **toolkit** repository, `metricseagle/metricseagle-toolkit` (plan, Project Structure), not metricseagle-web. T001 moves this spec folder there.

**Organization**: grouped by user story so each can be built and verified on its own. The CLI shell, the HTTP client, the scanner pipeline and the fixture servers are foundational, because every story's test runs through them.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: The user story this task belongs to (US1–US6)

## Path Conventions

Single package: `src/`, `tests/` at the toolkit repository root.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Repository, package and CI skeleton (plan, Timebox day 1)

- [X] T001 Copy `specs/002-scan-command/` (spec, plan, research, data-model, quickstart, contracts, checklists, this file) from metricseagle-web into `metricseagle/metricseagle-toolkit` at `specs/002-scan-command/`, and add the constitution copy at `.specify/memory/constitution.md`, using the canonical version current at that time (1.1.3 once the amendment naming the toolkit repository has merged). Then delete `specs/002-scan-command/` from metricseagle-web in a separate metricseagle-web PR whose description links the toolkit copy (plan, Summary: the toolkit copy becomes the source of truth).
- [X] T002 Create `package.json`:
  - Identity: `"name": "metricseagle"`, `"type": "module"`, `"bin": { "metricseagle": "dist/cli.js" }`, `"engines": { "node": ">=20" }`, `"files": ["dist", "README.md", "LICENSE"]`, and a `packageManager` pnpm pin.
  - Runtime dependencies pinned exactly: `htmlparser2` `12.0.0`, `es-module-lexer` `3.0.4`, `tldts` `7.4.19`.
  - Dev dependencies pinned exactly: `typescript` `7.0.2`, `vitest` `5.1.0`, `@peculiar/x509` `3.1.0`, `@types/node`, and a JSON Schema 2020-12 validator (for example `ajv` with `ajv-formats`).
  - Scripts: `build` (tsc), `typecheck`, `lint`, `test:unit`, `test:integration`, `test:e2e`, `test:e2e:demo`.
  - Then run `pnpm install` so `pnpm-lock.yaml` is committed (research R14).
- [X] T003 [P] Create `tsconfig.json` (strict, `module`/`moduleResolution` `NodeNext`, target ES2022, `outDir` `dist`, `rootDir` `src`, declaration off) and `tsconfig.test.json` that also includes `tests/`.
- [X] T004 [P] Create `vitest.config.ts` with three projects, `unit` (`tests/unit/**`), `integration` (`tests/integration/**`) and `e2e` (`tests/e2e/**`, `testTimeout` 60000, run serially), matching the `test:*` scripts in T002.
- [X] T005 [P] Configure ESLint (flat config, typescript-eslint) in `eslint.config.js`. First check that the pinned typescript-eslint version supports TypeScript 7.0.2; if its type-aware rules don't work, use the non-type-aware `recommended` config and record the choice in research R14. Add a rule that forbids imports of `node:fs` write APIs and `fetch` in `src/` (FR-005, FR-011; all network goes through `src/scan/http-client.ts`).
- [X] T006 [P] Create `.github/workflows/ci.yml`:
  - Matrix: Node 20, 22 and 24 on ubuntu-latest, each running `pnpm install --frozen-lockfile`, lint, typecheck, build, `test:unit`, `test:integration` and `test:e2e`.
  - A separate `demo-e2e` job on Node 24 runs `test:e2e:demo` with `DEMO_APP_URL` from repository variables.
  - Pin actions by commit SHA.
  - A `constitution-sync` job compares `.specify/memory/constitution.md` with the canonical copy in `metricseagle/metricseagle-constitution` (read with the same read-only token metricseagle-web uses, stored as a GitHub Actions secret) and fails when they differ (Constitution, Governance).
- [X] T007 [P] Create `renovate.json` (pin exact versions, group dev dependencies, never auto-merge) and `.github/CODEOWNERS`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Types, HTTP client, target handling, scanner pipeline, CLI shell and fixture servers that every story's checks and tests plug into.

**⚠️ CRITICAL**: no user story work starts until this phase is complete.

- [X] T008 Define the data-model shapes in `src/scan/types.ts`:
  - `Scan`, `CheckId` (the 14 ids in data-model order: `secrets`, `tls-certificate`, `tls-protocol`, `https-redirect`, `page-status`, `source-maps`, `header-csp`, `header-hsts`, `header-framing`, `header-nosniff`, `header-referrer-policy`, `supabase-rls`, `ttfb`, `page-weight`), `CHECK_ORDER`, `CheckResult`, `Finding`, `Location`, `FetchedResource`, `ScanError`.
  - `Severity` is `'critical' | 'high' | 'medium' | 'low' | 'info'`. `purpose` is `'page' | 'redirect' | 'http-check' | 'script' | 'import' | 'source-map'`. `method` is `'GET' | 'HEAD'`.
  - Define a `Check` interface: `(ctx: ScanContext) => { status, reason, measured, findings }`.
  - Define `ScanContext`: page response, final URL, origin, local flag, fetched scripts with bodies, maps, and the request log.
- [X] T009 [P] Implement target handling in `src/scan/target.ts`:
  - `normaliseUrl(input)` adds `https://` when the scheme is missing (FR-002) and rejects anything that is not `http:`/`https:` with `ScanError` code `invalid-url`.
  - `isLocal(url)` per research R7: hostname `localhost`, `*.localhost`, `*.local`, or an IP literal in loopback, RFC 1918, `fc00::/7`, link-local or `100.64.0.0/10`. It classifies by the host name as written, not by the resolved address.
  - `sameRegistrableDomain(a, b)` uses `tldts` (R5).
  - `sameOrigin(url, origin)` is an exact scheme, host and port match (R6).
- [X] T010 [P] Implement the concurrency queue in `src/scan/queue.ts`: at most 4 tasks in flight (FR-009), FIFO, and every task is cancelled when a given `AbortSignal` fires.
- [X] T011 Implement the HTTP client in `src/scan/http-client.ts` (research R2):
  - **Requests**: `request(url, { method, purpose, signal, maxBytes = 10 MB, followRedirects })` on `node:http`/`node:https`, GET or HEAD only, no body.
  - **Headers**: `User-Agent: metricseagle-scan/<version> (+https://metricseagle.com)` and `Accept-Encoding: gzip, deflate, br`. Never send cookies or authorization.
  - **Timeouts**: 10 s per request, combined with the scan signal.
  - **TLS options**: `rejectUnauthorized: false`, `minVersion: 'TLSv1'`, `ciphers: 'DEFAULT@SECLEVEL=0'`, `servername` set to the host.
  - **Recorded per request**: status, headers, `wireBytes` (bytes before decompression), `ttfbMs` (from request start to response headers), the decompressed body (gzip/deflate/br via `node:zlib`) and `truncated` when the cap was hit.
  - **Recorded for TLS**: `authorized`, `authorizationError`, `getPeerCertificate().valid_from/valid_to` and `getProtocol()`.
  - **Redirects**: when `followRedirects` is set, follow up to 5, recording each hop with purpose `redirect`.
  - **Request log**: every request, including failed ones, is appended to a request log as `FetchedResource`.
  - **Connection override**: read `METRICSEAGLE_SCAN_CONNECT_TO` (`host:port:addr:port`, comma-separated) through an injectable `connectTo` option. The connection goes to the mapped address while the URL, `Host` and SNI stay unchanged (contracts/cli.md). Accept an injectable `ca` option for tests.
- [X] T012 Implement the scanner pipeline in `src/scan/scanner.ts`. Signature: `scan(url, { connectTo?, ca?, budgetMs = 28000, now? }) → Scan`.
  1. Normalise the target and create an `AbortController` with the 28 s budget (R11).
  2. Fetch the page with `followRedirects`. If a redirect leaves the registrable domain, return a `Scan` with `error: { code: 'offsite-redirect', message }` without fetching the other host (Edge Cases).
  3. Set `origin` and `local`.
  4. Leave an asset-discovery hook for US1 and US4 (empty in this phase).
  5. Run every registered check in `CHECK_ORDER`. A check with no implementation yet returns `skipped` with reason `not implemented`.
  6. Set `partial` when the budget fired or a limit was hit.
  - If the page itself is unreachable, return a `Scan` whose `error` is `{ code: 'unreachable', message }`.
  - Never let a full secret value leave the check that found it: findings carry masked evidence only (FR-010).
- [X] T013 Implement the minimal output and CLI shell. These are the pieces every story's e2e test needs:
  - **`src/cli.ts`**: shebang, `node:util` `parseArgs` with the `scan` command, one positional URL, `--json`, `--help`/`-h` and `--version`/`-v`.
    - Unknown flags, a missing or extra URL, or an unknown command give a usage message on stderr and exit 2 (`invalid-arguments`).
    - Print exactly `Only scan sites you own or have permission to test.` to stderr before any request (FR-004).
    - Print `Note: METRICSEAGLE_SCAN_CONNECT_TO is set` when that variable is set.
    - Exit codes: 0 for no critical finding, 1 for at least one, 2 for `error` (FR-028, FR-029).
  - **`src/commands/scan.ts`**: wires the scanner to a reporter.
  - **`src/report/human.ts`**: a first version that prints the final URL and one line per finding (severity, title, fix, masked evidence and locations). US2 replaces this layout.
- [X] T014 [P] Implement the test certificate generator in `tests/fixtures/certs.ts` with `@peculiar/x509`, generated in memory once per test run and never written to the repository:
  - A test CA.
  - Leaves: `valid` for `*.example.test`, `expired`, `not-yet-valid`, `wrong-host` (for `other.invalid`), `self-signed` and `expires-in-10-days`.
  - Export PEM strings and a helper that writes the CA to a temporary file for `NODE_EXTRA_CA_CERTS`.
- [X] T015 [P] Implement the fixture server in `tests/fixtures/server.ts`:
  - `startSite(siteDef, { tlsLeaf })` starts an HTTPS server and an optional HTTP server on `127.0.0.1` with random ports.
  - It serves files and per-route headers, status, delay, chunked hangs and gzip/br from a site definition.
  - It logs every request (method, path, host), tracks `peakConcurrent` (the highest number of requests open at the same time), and returns `{ httpsPort, httpPort, connectTo: 'shop.example.test:443:127.0.0.1:<p>,shop.example.test:80:127.0.0.1:<p>', requests, close }`.
- [X] T016 [P] Implement the e2e harness in `tests/e2e/harness.ts`:
  - In `beforeAll`, run `pnpm build`, then `npm pack` into a temp directory, then install the tarball with `npm install --offline --prefix <tmp> <tarball>` (dependencies come from the npm cache that `pnpm install` filled; on an empty cache, fall back to one online install and log it).
  - `runCli(args, { connectTo, caFile })` spawns `<tmp>/node_modules/.bin/metricseagle scan …` with `NODE_EXTRA_CA_CERTS` and `METRICSEAGLE_SCAN_CONNECT_TO` set and `NO_COLOR` unset. It returns `{ stdout, stderr, exitCode, durationMs }`.
- [X] T017 [P] Unit tests for `src/scan/target.ts` in `tests/unit/target.test.ts`:
  - `example.com` becomes `https://example.com/`; `ftp://x` gives `invalid-url`.
  - `localhost`, `app.localhost`, `printer.local`, `127.0.0.1`, `10.1.2.3`, `192.168.0.1`, `172.16.0.1`, `[::1]` and `fd00::1` are local; `example.com` is not.
  - `www.example.co.uk` and `example.co.uk` share a registrable domain; `a.github.io` and `b.github.io` do not.
- [X] T018 [P] Integration test for the pipeline in `tests/integration/pipeline.test.ts` against the `offsite-redirect` fixture and a plain site:
  - Up to 5 redirects are followed and `origin` is the final origin.
  - A redirect to another registrable domain gives `error.code === 'offsite-redirect'` with no request to that host.
  - A dead port gives `error.code === 'unreachable'`.
  - Every check appears exactly once in `checks` in `CHECK_ORDER` (FR-019).
  - The request log contains only purposes `page` and `redirect` at this stage.

**Checkpoint**: `metricseagle scan https://shop.example.test` runs end to end against a fixture, prints the notice and exits 0. Every check is reported as `skipped: not implemented`.

---

## Phase 3: User Story 1 - Founder finds a leaked secret key (Priority: P1) 🎯 MVP

**Goal**: detect secret keys in inline scripts, same-origin JavaScript and imports, report them masked with their locations, and exit 1 on critical (FR-010, FR-012–FR-014; spec US1).

**Independent Test**: scan the `leaky` fixture. Each planted key type appears with the right severity and its locations, no full key appears in stdout or stderr, and the exit code is 1. The `placeholders` fixture gives no secret findings and exit 0.

### Tests for User Story 1 ⚠️ (write first, confirm they fail)

- [X] T019 [P] [US1] Create fixtures in `tests/fixtures/sites/leaky.ts`, `tests/fixtures/sites/placeholders.ts` and `tests/fixtures/sites/supabase-anon.ts` per the quickstart fixture table:
  - **leaky**: one fake, correctly shaped value per rule in research R8, spread across an external bundle, an inline script and an imported chunk. The same Stripe key appears in two files. An AWS ID appears alone in one file, and an ID plus secret near `secretAccessKey` in another. A Supabase project URL is included.
  - **placeholders**: `sk_live_xxxxxxxxxxxxxxxxxxxxxxxx`, `AKIAIOSFODNN7EXAMPLE`, `YOUR_KEY_HERE`, a value of one repeated character, and a low-entropy value.
  - **supabase-anon**: a Supabase URL with an anon JWT; the `sb_publishable_` variant on a second page.
  - Build every fake value at runtime from parts (for example `'sk_' + 'live_' + random`), so the toolkit repository never contains a literal that secret scanners flag.
- [X] T020 [P] [US1] Unit tests for the detectors in `tests/unit/secrets.test.ts`:
  - Each rule in research R8 matches its shape and gets its severity: `openai-api-key`, `anthropic-api-key`, `stripe-live-secret`, `supabase-service-role` (JWT and `sb_secret_`) and `aws-access-key-pair` are critical; `stripe-test-secret` and a lone `aws-access-key-id` are high; `supabase-anon-rls` is info.
  - `sk-ant-…` is not reported as OpenAI.
  - Stripe `pk_live_` is not reported.
  - Every placeholder from the R8 placeholder filter is dropped.
  - A secret pair found within 300 characters replaces the high AWS finding for that ID.
  - Masking gives `first4…last4`, and only the first 4 characters for values under 16.
  - Line and column are 1-based and correct in a single-line minified file.
- [X] T021 [P] [US1] Integration test in `tests/integration/us1-secrets.test.ts` against the `leaky`, `placeholders` and `supabase-anon` fixtures, covering spec US1 scenarios 1–4 and 6:
  - The duplicate key gives one finding with 2 locations.
  - The anon fixture gives one info `supabase-rls` finding.
  - The fixture request log contains no request to any `*.supabase.co` host (FR-008).
  - Third-party `<script src>` URLs are listed as skipped (`other origin`) and never requested.
- [X] T022 [P] [US1] e2e test in `tests/e2e/us1.e2e.test.ts`:
  - The `leaky` fixture exits 1 (US1 scenario 5), and the `placeholders` fixture exits 0.
  - For every planted key, assert that the full value appears in neither stdout nor stderr (SC-002).

### Implementation for User Story 1

- [X] T023 [P] [US1] Implement HTML extraction in `src/scan/html.ts` with `htmlparser2` (research R3). Return:
  - `<script src>` URLs resolved against `<base href>` and the page URL.
  - Inline `<script>` bodies with their 1-based starting line.
  - `<link rel="modulepreload" href>` URLs.
  - The `<meta http-equiv="Content-Security-Policy">` content.
  - A content-type check that returns nothing for non-HTML responses (Edge Cases: non-HTML target).
- [X] T024 [P] [US1] Implement import discovery in `src/scan/imports.ts` with `es-module-lexer` (research R4). Find static `import`/`export … from` and dynamic `import("literal")` specifiers, resolve them against the script URL, keep only same-origin ones, and search one level deep only.
- [X] T025 [US1] Add asset discovery to `src/scan/scanner.ts`:
  - Queue the HTML scripts and modulepreloads, then their imports, all through the queue. Purposes are `script` and `import`.
  - Fetch same origin only. Record other-origin URLs as skipped (`other origin`).
  - Cap at 50 scripts in total, imported chunks included, and 10,000,000 bytes per file; past the cap, mark items skipped and set `partial`.
  - Do not fetch `.map` or any guessed path (FR-006).
- [X] T026 [US1] Implement the secret rules in `src/scan/checks/secrets.ts` exactly as the research R8 table:
  - **Inputs**: inline scripts, scripts, and (when US4 is present) `sourcesContent`.
  - **Rules**: each has `rule`, a pattern, a severity, a title of at most 80 characters on one line, and a one-sentence fix of at most 160 characters that starts with a verb and, for keys, begins with rotating the key.
  - **JWT handling**: decode JWT payloads locally with base64url, never verifying them online.
  - **Filtering and dedup**: apply the placeholder filter; deduplicate by exact value and merge locations.
  - **Masking**: mask at creation (FR-010). The full value must not be stored on the `Finding`.
- [X] T027 [US1] Implement `src/scan/checks/supabase-rls.ts`. When a `https://<20 lowercase alphanumerics>.supabase.co` URL and an anon JWT or `sb_publishable_` key are both present, emit one `info` finding: title "Supabase anon key found: check Row Level Security", fix "Enable Row Level Security on every table and test each policy as an anonymous user." Otherwise the check passes. Make no request (FR-013).
- [X] T028 [US1] Register `secrets` and `supabase-rls` in `CHECK_ORDER` in `src/scan/scanner.ts` and make T019–T022 pass.

**Checkpoint**: the MVP. A founder can run the CLI and learn about leaked keys, with exit code 1 for CI.

---

## Phase 4: User Story 2 - Score and ranked fix list (Priority: P1)

**Goal**: the full human report (score, severity order, passed and skipped checks, time, closing line) and deterministic results (FR-021–FR-027; spec US2).

**Independent Test**: scan the `clean` fixture (score 100, closing line present) and the `leaky` fixture, then compare the output to snapshots. Two runs on the same fixture match apart from timings.

### Tests for User Story 2 ⚠️

- [X] T029 [P] [US2] Unit tests for scoring and ordering in `tests/unit/score.test.ts`:
  - The formula is `max(0, 100 − 30·critical − 15·high − 7·medium − 3·low)`, then `min(score, 40)` when there is at least one critical.
  - Info findings and skipped checks add nothing.
  - 4 criticals give 0.
  - Findings are sorted by severity, then `CHECK_ORDER`, then first location.
- [X] T030 [P] [US2] Unit tests for the human report in `tests/unit/report-human.test.ts`:
  - Section order matches contracts/cli.md: target → final URL, the score line (with `(partial: …)` when partial), findings, `Passed`, `Skipped`, the `Time`/`TTFB`/`Weight` line, and the closing line.
  - The closing line is exactly `Outside-in checks only. For timeouts, retries, LLM spend, logging and rate limits inside your code, book a Production check: https://metricseagle.com/?ref=scan#offers`.
  - There are no ANSI codes when not a TTY or when `NO_COLOR` is set (FR-027).
- [X] T031 [P] [US2] e2e test in `tests/e2e/us2.e2e.test.ts` (spec US2 scenarios 1–4):
  - Spawn with a fixture server and assert the notice is the first stderr line and that it was printed before the server logged its first request (compare timestamps).
  - The `clean` fixture shows `Score 100/100` and the closing line.
  - Two runs against `leaky` give identical output after timing values are stripped (FR-023).

### Implementation for User Story 2

- [X] T032 [P] [US2] Implement `src/scan/score.ts`, holding `computeScore(findings)` and `sortFindings(findings)` (data-model, Scoring).
- [X] T033 [US2] Rewrite `src/report/human.ts` to the layout in contracts/cli.md:
  - Severity labels: `CRITICAL`, `HIGH`, `MEDIUM`, `LOW`, `INFO`.
  - Under each finding, the fix and then the masked evidence with location (`url:line:column`, or the original source for maps).
  - Passed checks with their `measured` values (for example `tls-certificate (expires in 71 days)`).
  - Skipped checks with reasons, including third-party script URLs.
  - Time in seconds with one decimal, TTFB in ms, and weight in KB with `(HTML + same-origin JS)`.
  - Colours only when `process.stdout.isTTY` and `NO_COLOR` is unset.
- [X] T034 [US2] Add a progress line on stderr in `src/commands/scan.ts`, shown only when stderr is a TTY and `--json` is off (contracts/cli.md, Streams). Wire `computeScore` into `src/scan/scanner.ts` so `Scan.score` is set.

**Checkpoint**: US1 and US2 together form the founder-facing product.

---

## Phase 5: User Story 3 - Security headers, HTTPS and TLS (Priority: P2)

**Goal**: header, HTTPS-redirect and TLS checks with the severities from spec US3 (FR-016, FR-017).

**Independent Test**: scan `clean` (all pass), `bare` (header findings plus high `https-redirect`) and each `tls-*` fixture (critical, or high for expires-in-10-days), and confirm the report is still complete for every bad certificate.

### Tests for User Story 3 ⚠️

- [X] T035 [P] [US3] Create fixtures in `tests/fixtures/sites/clean.ts`, `tests/fixtures/sites/bare.ts` and `tests/fixtures/sites/tls.ts`:
  - **clean**: full headers (CSP with `frame-ancestors 'none'`, HSTS `max-age=31536000`, `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`) and HTTP 301 to HTTPS.
  - **bare**: no security headers, and HTTP serves 200 content. Add route variants: CSP with `'unsafe-inline'` and no nonce, CSP `script-src *`, HSTS `max-age=600`, `X-Frame-Options: ALLOWALL`, `Referrer-Policy: unsafe-url`, a meta-only CSP with `frame-ancestors`, and a `Content-Security-Policy-Report-Only`-only response.
  - **tls**: one site per leaf from T014.
- [X] T036 [P] [US3] Unit tests for the header rules in `tests/unit/headers.test.ts`, following research R10 for every variant in T035:
  - Missing CSP is medium; weak CSP is low.
  - HSTS missing or with `max-age` < 15768000 is medium.
  - Framing is medium unless the header CSP has `frame-ancestors` or `X-Frame-Options` is `DENY`/`SAMEORIGIN`. A meta CSP never counts for framing.
  - Missing `nosniff` is low; a missing or `unsafe-url` Referrer-Policy is low.
  - A Report-Only CSP does not count.
- [X] T037 [P] [US3] Integration test in `tests/integration/us3-headers-tls.test.ts` (spec US3 scenarios 1–8):
  - `bare` and `clean` produce the expected findings.
  - The plain-HTTP 200 gives high `https-redirect`, and a refused HTTP port passes.
  - Expired, not-yet-valid, wrong-host and self-signed certificates are each critical `tls-certificate`, and the other checks still have results.
  - Expires-in-10-days is high; a 20-day leaf is low.
  - A local target (`127.0.0.1` with no `connectTo`) skips `tls-certificate`, `tls-protocol`, `https-redirect` and `header-hsts` with reason `local target`, and its score is unaffected.
  - A non-default HTTPS port skips `https-redirect` (`non-default port`).
  - An `http://` input that redirects to HTTPS is followed and the HTTPS page is scanned.

### Implementation for User Story 3

- [X] T038 [P] [US3] Implement `src/scan/checks/headers.ts` with five checks: `header-csp`, `header-hsts`, `header-framing`, `header-nosniff` and `header-referrer-policy` (research R10). The meta CSP comes from `src/scan/html.ts`. `header-hsts` is skipped on non-HTTPS and local targets.
- [X] T039 [P] [US3] Implement `src/scan/checks/tls.ts` with two checks:
  - **`tls-certificate`**: any `authorizationError` is critical with a rule per error (`cert-expired`, `cert-not-yet-valid`, `cert-hostname-mismatch`, `cert-self-signed`, `cert-untrusted`); otherwise expiry within 14 days is high and within 30 days is low. Set `measured.daysToExpiry`.
  - **`tls-protocol`**: a protocol below `TLSv1.2` is high. Set `measured.protocol`.
  - Both are skipped for `http:` and local targets.
- [X] T040 [P] [US3] Implement `src/scan/checks/https-redirect.ts`:
  - For HTTPS targets on the default port, send one GET to `http://<host><path>` with purpose `http-check` and no redirect following.
  - Pass on 301/302/307/308 with an `https:` Location, or when nothing answers. Anything else is high.
  - For `http:` input whose page did not end on HTTPS, report high "Site served over plain HTTP" (spec US3 scenario 8).
  - Skip for local targets and non-default ports.
- [X] T041 [US3] Start the `http-check` request in parallel with asset discovery in `src/scan/scanner.ts`, register the 8 new checks in `CHECK_ORDER`, and make T035–T037 pass.

**Checkpoint**: US1–US3 work independently. Header and TLS fixtures pass without US4–US6.

---

## Phase 6: User Story 4 - Exposed source maps (Priority: P2)

**Goal**: find referenced, reachable source maps (including inline `data:` maps), report them as high, and scan their `sourcesContent` for secrets, without ever guessing a map path (FR-006, FR-015; spec US4).

**Independent Test**: scan the `maps` fixture. There is a high finding for the reachable map and the inline map, a secret found inside `sourcesContent` with `originalSource` set, no finding for the missing map, and the fixture log shows no request for `<script>.map` of the unreferenced script.

### Tests for User Story 4 ⚠️

- [X] T042 [P] [US4] Create the fixture in `tests/fixtures/sites/maps.ts` with 5 scripts:
  - `a.js`: a `//# sourceMappingURL=a.js.map` comment pointing to a reachable map whose `sourcesContent` holds a runtime-built fake Stripe live key in `src/pay.ts`.
  - `b.js`: no comment, but a `SourceMap: b.js.map` header pointing to a reachable map.
  - `c.js`: a reference to a map that returns 404.
  - `d.js`: a reference to a URL that returns 200 HTML.
  - `e.js`: an inline `data:application/json;base64,…` map.
  - `f.js`: no reference at all, with `f.js.map` present on the server.
- [X] T043 [P] [US4] Integration test in `tests/integration/us4-sourcemaps.test.ts` (spec US4 scenarios 1–4):
  - One high `source-maps` finding lists `a.js.map`, `b.js.map` and the `e.js` inline map, deduplicated.
  - A critical secret finding has `originalSource: 'src/pay.ts'`.
  - Neither `c` nor `d` is reported.
  - The fixture log never contains `/f.js.map`.
  - With 11 referenced maps, only 10 are fetched and the scan is `partial`.

### Implementation for User Story 4

- [X] T044 [US4] Implement `src/scan/sourcemaps.ts` (research R9):
  - **Map reference**: the last `//# sourceMappingURL=` (or `//@`) comment, falling back to the `SourceMap`/`X-SourceMap` response header.
  - **Inline maps**: decode `data:` URLs in place.
  - **Remote maps**: resolve against the script URL and fetch same-origin only, with purpose `source-map`, at most 10, capped at 10 MB each.
  - **Validity**: accept a map only when it is JSON with `version: 3` and `mappings` or `sections`.
  - **Output**: `sources`/`sourcesContent` pairs, including those inside `sections`.
- [X] T045 [US4] Implement `src/scan/checks/source-maps.ts`: one high finding titled "Public source maps", fix "Stop uploading .map files to production, or restrict them to your error tracker.", with each map URL as a location. For an inline map, the location is the script URL.
- [X] T046 [US4] Feed map `sourcesContent` into `src/scan/checks/secrets.ts` with `Location.originalSource` set, call `sourcemaps.ts` after script fetching in `src/scan/scanner.ts`, register `source-maps`, and make T042–T043 pass.

**Checkpoint**: source maps are covered, and secrets hidden in maps are now found.

---

## Phase 7: User Story 5 - CI with `--json` and exit codes (Priority: P2)

**Goal**: one JSON document on stdout matching `contracts/scan-report.schema.json`, all other output on stderr, and exit codes 0/1/2 including on errors (FR-028–FR-030; spec US5).

**Independent Test**: run the packed CLI with `--json` against `clean`, `leaky`, an unreachable port and invalid arguments. stdout always parses and validates against the schema, and the exit codes are 0, 1, 2 and 2.

### Tests for User Story 5 ⚠️

- [X] T047 [P] [US5] Contract test in `tests/unit/report-json.test.ts`:
  - Load `specs/002-scan-command/contracts/scan-report.schema.json` and validate the JSON reporter's output for a success, a partial and an error `Scan` with Ajv (2020-12, formats).
  - `formatVersion` is `1`, and `productionCheckUrl` is `https://metricseagle.com/?ref=scan#offers`.
  - Titles are ≤ 80 characters and fixes ≤ 160 characters, with no newline.
- [X] T048 [P] [US5] e2e test in `tests/e2e/us5.e2e.test.ts` (spec US5 scenarios 1–4, SC-005):
  - stdout is exactly one JSON document plus a newline, and the notice is on stderr.
  - `clean` exits 0, `leaky` exits 1, and a `bare`-like site with only high findings exits 0.
  - An unreachable port exits 2 with `error.code === 'unreachable'`, and the `offsite-redirect` fixture exits 2 with `error.code === 'offsite-redirect'`.
  - `--help`, `-h` and `scan --help` print usage to stdout and exit 0; `--version` and `-v` print exactly the package version and exit 0; none of them sends a request (the fixture log stays empty).
  - An unknown flag `--foo`, `scan` with no URL, and `ftp://x` exit 2 with JSON `error` codes `invalid-arguments`/`invalid-url`.
  - All stdout validates against the schema.

### Implementation for User Story 5

- [X] T049 [US5] Implement `src/report/json.ts`:
  - Serialise `Scan` to the schema's fields (`formatVersion: 1`, `tool { name, version }`, `requestedUrl`, `finalUrl`, `startedAt`, `durationMs`, `partial`, `local`, `score` (null only on error), `counts`, `findings`, `checks`, `requests`, `productionCheckUrl`, `error`), with every nullable field present as `null`.
  - The output is one `JSON.stringify` plus `\n`.
- [X] T050 [US5] In `src/cli.ts`, route `--json` to `src/report/json.ts` and make argument and URL errors produce a schema-valid JSON error document on stdout when `--json` is present. Add a top-level catch that maps unexpected errors to `error.code: 'internal'` and exit 2 without printing a stack trace that could contain fetched content.
- [X] T051 [US5] Write the JSON output section of `README.md`: schema link, field overview, exit codes, and a GitHub Actions example that saves the report as an artifact and pins `metricseagle@<exact version>` (Constitution II).

**Checkpoint**: CI use works; the tool can sit in a pipeline.

---

## Phase 8: User Story 6 - Response time and page weight (Priority: P3)

**Goal**: measure TTFB and the wire weight of the HTML plus same-origin JavaScript, with low/medium thresholds (FR-018; spec US6).

**Independent Test**: scan `slow-heavy` (medium TTFB at 2.5 s, medium weight at 3.5 MB) and a fast small site (both passed, values shown).

### Tests for User Story 6 ⚠️

- [X] T052 [P] [US6] Create the fixture `tests/fixtures/sites/slow-heavy.ts`: a 2500 ms delay before the page headers, and same-origin scripts totalling 3.5 MB on the wire. Add a variant with a 1000 ms delay and 1.5 MB.
- [X] T053 [P] [US6] Integration test in `tests/integration/us6-performance.test.ts` (spec US6 scenarios 1–2):
  - 2.5 s gives medium `ttfb`, 1 s gives low, and a fast site passes with `measured.ms` set.
  - 3.5 MB gives medium `page-weight`, 1.5 MB gives low.
  - Boundary: exactly 1,000,000 bytes passes, 1,000,001 bytes gives low.
  - `measured` includes `bytes`, `htmlBytes`, `scriptBytes` and `scriptsCounted`.
  - Gzip-served scripts count their compressed bytes.

### Implementation for User Story 6

- [X] T054 [US6] Implement `src/scan/checks/performance.ts` with two checks:
  - **`ttfb`**: the final page request's `ttfbMs`; > 800 ms is low and > 2000 ms is medium.
  - **`page-weight`**: the sum of `wireBytes` for the page and every `script`/`import` request (maps excluded); > 1,000,000 bytes is low and > 3,000,000 bytes is medium.
  - Each finding's fix mentions what to look at first.
  - The report note says third-party scripts, images, fonts and styles are not counted.
- [X] T055 [US6] Register `ttfb` and `page-weight` in `src/scan/scanner.ts`, and make T052–T053 pass.

**Checkpoint**: all 14 checks are implemented.

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: the remaining edge cases, global guarantees (SC-002–SC-004, FR-031), the demo-app e2e, and release.

- [X] T056 [P] Implement `src/scan/checks/page-status.ts`: a 4xx/5xx final page response is high "Page returned <status>"; otherwise it passes. Register it, then add tests to `tests/integration/edge-cases.test.ts`:
  - A 404 HTML page still runs the header and script checks.
  - A JSON endpoint runs the header and TLS checks, with scripts and maps skipped as `not an HTML page`.
  - Gzip and br bodies are scanned after decompression.
  - A cookie set by the page is not sent on later requests.
- [X] T057 [P] Write the request-log guarantee e2e in `tests/e2e/requests.e2e.test.ts` (SC-004, FR-006, FR-007). For every fixture in `tests/fixtures/sites/`, compare the fixture server's request log with the CLI's JSON `requests`, and assert that:
  - every request is GET or HEAD with no body;
  - every request has one of the 6 purposes and its path is the page, a redirect hop, a referenced script or import, or a referenced map;
  - no request goes to `/robots.txt`, `/.env`, `/.git/`, an unreferenced `.map` or any other host;
  - no request carries `Cookie` or `Authorization`;
  - on the `typical` and `many-scripts` fixtures (with 200 ms added per response), `peakConcurrent` ≤ 4 (FR-009).
- [X] T058 [P] Write the no-leak e2e in `tests/e2e/no-leak.e2e.test.ts` (SC-002). Run every fixture in both output modes and assert that no full planted value appears in stdout or stderr, including error paths and `--json` `requests`.
- [X] T059 [P] Write the budget and timing e2e in `tests/e2e/timing.e2e.test.ts`:
  - **`typical`** (1 page, 20 scripts, 5 MB, 50 ms latency): finishes in < 30 s (SC-003).
  - **`hang`** (responses never finish): reports `durationMs` ≤ 30000 and exits within 32 s of the spawn (the one-off install happens in `beforeAll`, not in the timed run), with `partial: true`, unfinished items skipped as `time budget`, and exit 0 or 1 (FR-029, FR-031).
  - **Limits**: 60 referenced scripts fetch only 50 and the scan is `partial`.
  - Add the `typical`, `hang` and `many-scripts` fixtures under `tests/fixtures/sites/`.
- [X] T060 [P] Write the no-telemetry e2e in `tests/e2e/no-telemetry.e2e.test.ts` (FR-005):
  - Create `tests/e2e/connect-recorder.cjs`, preloaded through `NODE_OPTIONS=--require <path>`. It wraps `net.connect`, `net.createConnection` and `tls.connect`, and appends every target address and port to a temp file.
  - Scan the `clean`, `leaky` and `supabase-anon` fixtures with and without `--json`.
  - Assert that every recorded target is `127.0.0.1` on one of that fixture's ports, and that no target is a DNS lookup or a connection to anything else.
  - Add a lint check that `src/` contains no `metricseagle.com` URL outside `src/report/` (closing line) and `src/scan/http-client.ts` (User-Agent).
- [X] T061 Write the demo-app e2e in `tests/e2e/demo.e2e.test.ts` and `tests/e2e/demo-expected.json` (Constitution VI):
  - Scan `process.env.DEMO_APP_URL` with the packed CLI and `--json`.
  - Assert exit code 0 or 1, schema validity, and that the check statuses and finding `rule`s equal `demo-expected.json`.
  - Fill `demo-expected.json` from the first verified run and review it by hand.
  - Fail (not skip) when `DEMO_APP_URL` is unset in CI.
- [X] T062 [P] Create `.github/workflows/release.yml`. On a `v*` tag, on Node 24 (npm ≥ 11.5, needed for trusted publishing):
  - Build, test, and run `npm publish --provenance --access public` through npm trusted publishing (OIDC `id-token: write`, no `NPM_TOKEN`).
  - Run `npm sbom --sbom-format cyclonedx > sbom.cdx.json` and attach it to the GitHub release.
  - Pin actions by SHA (research R14).
- [X] T063 [P] Finish `README.md`: the one-line command, what is checked and what is not (one page, no runtime-injected scripts, no probing), the authorization notice, privacy ("sends nothing to us"), exit codes, the env var `METRICSEAGLE_SCAN_CONNECT_TO` as a testing aid, and the Node ≥ 20 requirement.
- [ ] T064 Run `quickstart.md` end to end:
  - Run all `pnpm test:*` suites.
  - Scan metricseagle.com by hand and expect no critical or high findings and a score of at least 90.
  - Time `npx metricseagle@<rc> scan <url>` from a clean machine against SC-006 (< 1 minute from typing to score).
  - Scan one real site of about the typical size (1 page, ~20 scripts) 10 times from home broadband and record how many finish under 30 s (SC-003).
  - Record the results in `specs/002-scan-command/checklists/release.md`.
- [ ] T065 Publish the first release (`v0.1.0` tag) to reserve the `metricseagle` npm name, confirm the provenance badge and the SBOM on the release, and then run the 5-founder readability check (SC-007, at least 4 of 5). Record the result in `specs/002-scan-command/checklists/release.md`.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependencies. T001 first; T003–T007 in parallel after T002.
- **Foundational (Phase 2)**: depends on Setup. T008 first. T009, T010, T014, T015 and T017 run in parallel. T011 depends on T008; T012 on T009–T011; T013 on T012. T016 depends on T013, and T018 on T012 and T015. **Blocks all user stories.**
- **US1 (Phase 3)**: after Phase 2. 🎯 MVP.
- **US2 (Phase 4)**: after Phase 2. It doesn't need US1 code, but its snapshot tests use the `leaky` fixture (T019), so build US1 first or take T019 early.
- **US3 (Phase 5)**: after Phase 2; independent of US1 and US2. It touches `src/scan/html.ts` (T023) only to read the meta CSP: if US3 is built before US1, T038 reads the meta CSP itself and T023 later takes that over.
- **US4 (Phase 6)**: after US1. It extends script fetching (T025) and feeds the secret rules (T026).
- **US5 (Phase 7)**: after Phase 2; independent. Its e2e uses the `clean` (T035) and `leaky` (T019) fixtures.
- **US6 (Phase 8)**: after US1 for script wire bytes (T025). Without US1, only the HTML weight is measurable.
- **Polish (Phase 9)**: after all stories. T061 also needs the demo app deployed and `DEMO_APP_URL` set.

### User Story Dependency Graph

```text
Setup → Foundational ─┬─ US1 (P1, MVP) ─┬─ US4 (P2)
                      │                 └─ US6 (P3)
                      ├─ US2 (P1)
                      ├─ US3 (P2)
                      └─ US5 (P2)
                                   all ─→ Polish (T056–T065)
```

### Within Each User Story

- Fixtures and tests first, confirmed failing.
- Extraction and discovery (`html.ts`, `imports.ts`, `sourcemaps.ts`) before checks.
- Checks before registering them in `scanner.ts`.
- The story checkpoint is green before moving on.

### Parallel Opportunities

- Phase 1: T003, T004, T005, T006 and T007.
- Phase 2: T009, T010, T014, T015 and T017 together; then T016 alongside T018.
- US1: T019, T020, T021 and T022 together; T023 alongside T024.
- US2: T029, T030 and T031 together; T032 alongside the tests.
- US3: T035, T036 and T037 together; T038, T039 and T040 together (three separate files).
- US4: T042 alongside T043.
- US5: T047 alongside T048.
- US6: T052 alongside T053.
- Polish: T056, T057, T058, T059, T060, T062 and T063.
- Across stories, after Phase 2: US2, US3 and US5 can proceed in parallel with US1.

---

## Parallel Example: User Story 1

```bash
# Tests and fixtures together:
Task: "Create leaky/placeholders/supabase-anon fixtures in tests/fixtures/sites/"
Task: "Unit tests for detectors in tests/unit/secrets.test.ts"
Task: "Integration test in tests/integration/us1-secrets.test.ts"
Task: "e2e test in tests/e2e/us1.e2e.test.ts"

# Extraction modules together:
Task: "Implement HTML extraction in src/scan/html.ts"
Task: "Implement import discovery in src/scan/imports.ts"
```

## Parallel Example: User Story 3

```bash
Task: "Implement src/scan/checks/headers.ts"
Task: "Implement src/scan/checks/tls.ts"
Task: "Implement src/scan/checks/https-redirect.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1)

1. Phase 1 Setup, then Phase 2 Foundational.
2. Phase 3 (US1): leaked-key detection with exit code 1.
3. **Stop and validate**: run T021 and T022, and scan a real site you own by hand.
4. This alone is worth shipping as `0.1.0-rc`.

### Incremental Delivery (maps to the plan's 5-day timebox)

| Day | Tasks | Result |
| --- | --- | --- |
| 1 | T001–T018 | Pipeline, client, CLI shell, fixtures |
| 2 | T019–T028, T042–T046 | US1 and US4: secrets and source maps |
| 3 | T035–T041, T052–T055 | US3 and US6: headers, TLS, redirect, performance |
| 4 | T029–T034, T047–T051, T056–T060 | US2 and US5 output, edge cases, global guarantees |
| 5 | T061–T065 | Demo e2e, release, README, first publish, manual checks |

### If the timebox runs short (plan.md, cut order)

1. Drop T024 (imports one level deep) and its fixture parts; HTML-listed scripts remain.
2. Drop the `tls-protocol` half of T039.
3. Drop the weak-CSP sub-rule in T038.

Each cut leaves every other task and acceptance scenario valid. Record any cut in `spec.md` (Constitution VI: the spec follows reality).

---

## Notes

- Fake secrets in fixtures are always assembled at runtime so the repository holds no literal key-shaped strings (Constitution VIII; avoids push-protection blocks).
- Never log a fetched body or a full secret in test failure messages; assert on masked values.
- Commit per task or logical group with Conventional Commits (`feat(scan): …`, `test(scan): …`).
- Stop at any checkpoint to validate the story on its own.

## Implementation Notes (2026-11-09)

Status: T001–T060, T062 and T063 are done. T061, T064 and T065 are open; see below.

Where the code differs from the task text:

- **T002/T003 (versions)**: TypeScript 6.0.3 instead of 7.0.2 (typescript-eslint 8.72.1 supports TypeScript `<6.1.0`; R1 risk confirmed), vitest 4.1.12 instead of 5.1.0 (5.x needs Node ≥ 22.12), `engines` `>=20.19.0` (htmlparser2 12 needs it). `reflect-metadata` 0.2.2 is an extra dev dependency for `@peculiar/x509`. No `devEngines` field: npm refuses to `pack` on other Node versions when it is set. Details in research R1, R12, R14.
- **T006 (CI)**: pnpm 11 needs Node ≥ 22.13, so the test job installs, builds and installs the packed tarball on Node 24, then switches to the matrix Node (20.19.0, 22, 24) to run all suites.
- **T016 (harness)**: the tarball is installed offline from the pnpm store by `scripts/install-packed.mjs` (pnpm does not fill npm's cache, so `npm install --offline` could not work). The CLI is spawned with `process.execPath`, so the matrix Node is the one tested.
- **T019, T035, T042, T052, T059 (fixtures)**: all fixture sites live in `tests/fixtures/sites/index.ts`; fake values are built in `tests/fixtures/fake.ts`.
- **T030, T047**: both reporter tests are in `tests/unit/reports.test.ts`.
- **T025**: imports named in inline `<script type="module">` blocks are followed too (they are part of the HTML).
- **T057 (FR-009)**: peak concurrency is measured inside the CLI process by `tests/e2e/inflight-recorder.cjs`. The fixture server over-counts: it sees the next request before it finishes writing the previous response.
- **T059**: the `hang` fixture has 16 scripts. With 6, each request's own 10 s timeout ended the scan before the 28 s budget. Scripts or maps that time out are now listed as skipped (`timed out`) and make the scan partial.

Open:

- **T061**: the test is written and wired into CI (`demo-e2e` job). `DEMO_APP_URL` is set to `https://demo.metricseagle.com` (decided 2026-11-09). The job fails until the demo app is deployed there (demo VPS, Cloudflare Tunnel; its own spec) and `tests/e2e/demo-expected.json` is filled from a verified run.
- **T064**: automated suites pass on Node 20.19.0 and 24; metricseagle.com scanned 100/100, no findings, 0.2 s (2026-11-09). The `npx` timing from a clean machine (SC-006) and the 10 home-broadband runs (SC-003) need a published package. Recorded in `checklists/release.md`.
- **T065**: deferred to launch (owner, 2026-11-10). Publishing to npm makes the compiled code public, and the constitution says "Code stays private during the build"; nothing is published, not even a name placeholder, until the launch and licence decision.
- **T061 filled** (2026-11-13): `demo-expected.json` from a verified scan of `https://demo.metricseagle.com`, which serves the spec-003 placeholder (bare nginx, no app yet; metricseagle-web `8d159bd`). Checked by hand: no CSP, HSTS, framing, nosniff or Referrer-Policy header (5 checks failed, 3 medium and 2 low findings); `http://` answers 301 to `https://`; no scripts or source maps; 611 bytes. Three runs gave the same result. It is refilled when metricseagle-web spec 004 replaces the placeholder with the demo app.
