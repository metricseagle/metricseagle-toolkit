# Research: `metricseagle scan <url>`

**Feature**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md) | **Date**: 2026-11-09

Each item records the decision, why, and what else was considered. Versions were checked against the npm registry on 2026-11-09 and are pinned exactly in `package.json`.

## R1. Runtime and Node versions

- **Decision**: ship ESM JavaScript compiled from TypeScript, `"engines": { "node": ">=20.19.0" }`. CI tests on Node 20.19.0, 22 and 24.
- **Implementation note (2026-11-09)**: the floor is 20.19.0, not 20.0, because `htmlparser2` 12 requires it. pnpm 11 itself needs Node ≥ 22.13, so the CI test job installs, builds and installs the packed tarball on Node 24, then switches to the matrix Node to run every suite (see R12).
- **Rationale**: Node 20 is an owner-mandated floor. Node 20 reached end of life on 30 Apr 2026, so many users run 22 or 24; the matrix covers all three. Everything used here (`node:util` `parseArgs`, `node:tls`, `node:zlib` with Brotli, `AbortSignal.timeout`) exists in Node 20.
- **Alternatives**: raising the floor to 22 (cleaner, but it overrides the spec; raised as an open point in the completion report); bundling a single file with a bundler (smaller install, but one more tool to pin and review; not needed with 3 small runtime dependencies).

## R2. HTTP client

- **Decision**: a small client written on `node:http` and `node:https` (about 200 lines). It handles redirects manually, decompression (gzip, deflate, br), byte caps, per-request timeouts through an `AbortSignal`, and records per request: status, headers, bytes on the wire, time to first byte, and for TLS the peer certificate, `authorized`/`authorizationError` and negotiated protocol.
- **Rationale**: global `fetch` (undici) hides the certificate, the negotiated TLS version and the wire size, and follows redirects in ways that make "every URL requested" harder to log. TLS details are required by FR-017; wire size by FR-018; a complete request log by FR-006 and SC-004. Connections use `rejectUnauthorized: false` so a bad certificate is recorded instead of aborting the scan (spec, US3 scenario 6), and `minVersion: 'TLSv1'` with `ciphers: 'DEFAULT@SECLEVEL=0'` so a server stuck below TLS 1.2 can still be detected and reported, not just fail.
- **Alternatives**: `undici.request` with a custom connector (gets the socket, but adds a dependency and still needs manual redirect logic); `got`/`axios` (large, hide the same details).

## R3. HTML parsing

- **Decision**: `htmlparser2` 12.0.0 to extract `<script src>`, inline `<script>` bodies (with their starting line), `<link rel="modulepreload" href>`, `<meta http-equiv="Content-Security-Policy">` and `<base href>`.
- **Rationale**: regular expressions break on attributes in odd orders, comments and CDATA; htmlparser2 is small, fast, has no dependencies of its own, and reports positions for line numbers.
- **Alternatives**: `parse5` (spec-exact but heavier, more than needed); `cheerio` (pulls in many packages).

## R4. Static imports one level deep

- **Decision**: `es-module-lexer` 3.0.4 on each fetched same-origin script to find static `import ... from "x"` and `export ... from "x"` specifiers, plus dynamic `import("literal")` with a string literal. Only same-origin specifiers resolved against the script URL are fetched, and only from the scripts found in the HTML (one level).
- **Rationale**: Vite and similar builds split code into chunks the HTML does not list; the lexer is tiny (WASM, used by Vite itself) and handles minified code. Fetching only specifiers the code literally names keeps FR-006 ("no guessed paths").
- **Alternatives**: regular expressions (miss minified forms, false hits in strings); a full parser such as `acorn` (slower, more code; not needed).
- **Note**: Next.js loads most chunks through its runtime, not static imports, and lists them as `<script src>` in the HTML, which the scan already sees. Chunks loaded only at runtime remain out of scope (spec, Edge Cases).

## R5. "Same registrable domain" for page redirects

- **Decision**: `tldts` 7.4.19, which bundles the Public Suffix List, to compare the registrable domain (eTLD+1) of the input URL and each redirect target. The list is fixed at the pinned version; no network lookup.
- **Rationale**: the spec stops at redirects that leave the user's domain (for example to a login provider) but must allow `www` to apex and `app.` subdomains. A suffix-aware comparison is the only correct way (`example.co.uk`, `user.github.io`).
- **Alternatives**: comparing host names without `www.` (wrong for subdomains and multi-part suffixes); fetching the Public Suffix List at runtime (violates FR-005).

## R6. "Same origin" for scripts and maps

- **Decision**: after page redirects, the scan origin is the final page URL's scheme, host and port. Scripts and maps are fetched only when their resolved URL has that exact origin. Everything else is listed as skipped ("other origin").
- **Rationale**: matches the spec wording and the browser's definition; it never touches a CDN or third party.
- **Alternatives**: same registrable domain (would fetch from `cdn.example.com`; more coverage, but goes beyond what the spec allows).

## R7. Local targets

- **Decision**: a target counts as local when its host name is `localhost`, ends in `.localhost` or `.local`, or is an IP literal in a loopback, private (RFC 1918, `fc00::/7`), link-local or CGNAT range. Classification uses the host name as written, not the resolved address.
- **Rationale**: deterministic, needs no DNS lookup, and lets the test suite give fixture sites public-looking names (R12) while still exercising the local-target path explicitly.
- **Alternatives**: classifying by resolved IP (catches `dev.example.com → 10.0.0.5`, but makes tests depend on resolver tricks and changes results depending on the network).

## R8. Secret detection rules

All rules run on: HTML inline scripts, same-origin scripts, and `sourcesContent` of fetched or inline source maps. Matches are deduplicated by exact value.

| Rule | Pattern (summary) | Severity |
| --- | --- | --- |
| `openai-api-key` | `sk-proj-`, `sk-svcacct-`, `sk-admin-` followed by 20+ of `[A-Za-z0-9_-]`; legacy `sk-` + 48 alphanumerics (excluding `sk-ant-`) | critical |
| `anthropic-api-key` | `sk-ant-api\d\d-` or `sk-ant-admin\d\d-` followed by 80+ of `[A-Za-z0-9_-]` | critical |
| `stripe-live-secret` | `sk_live_` or `rk_live_` followed by 24+ alphanumerics | critical |
| `stripe-test-secret` | `sk_test_` or `rk_test_` followed by 24+ alphanumerics | high |
| `supabase-service-role` | a JWT (`eyJ…​.eyJ…​.…`) whose payload has `"role":"service_role"` and an `iss` containing `supabase`, **or** a key starting `sb_secret_` | critical |
| `aws-access-key-id` | `\b(AKIA\|ASIA)[A-Z0-9]{16}\b` | high |
| `aws-access-key-pair` | an access key ID **and**, in the same file, a 40-character `[A-Za-z0-9/+]` string within 300 characters after `secret`, `secretAccessKey` or `aws_secret` (any case) | critical (replaces the high finding for that ID) |
| `supabase-anon-rls` (info) | `https://<20 lowercase alphanumerics>.supabase.co` **and** a JWT with `"role":"anon"` or a key starting `sb_publishable_` | info |

- **Rationale**: prefixes come from each provider's documented key formats and from the rule sets in gitleaks and GitHub secret scanning. Supabase replaced JWT keys with `sb_secret_`/`sb_publishable_` keys in 2025; both forms are in use, so both are covered (the `sb_secret_` key is the successor of `service_role` and carries the same risk). JWTs are decoded locally (base64url, no signature check); nothing is sent to Supabase (FR-008).
- **Placeholder filter** (FR-014): drop a match when the part after the prefix contains `x{6,}`, `X{6,}`, `0{8,}`, `your`, `example`, `placeholder`, `dummy`, `fake`, `test1234` (any case), is one repeated character, or has Shannon entropy below 3.0 bits per character. AWS's documented example IDs (`AKIAIOSFODNN7EXAMPLE` and similar ending in `EXAMPLE`) are dropped.
- **Location**: URL, 1-based line and column (columns matter in single-line minified bundles), and for maps the original source path.
- **Masking** (FR-010): `first4…last4`; values shorter than 16 characters show only the first 4. Masking happens when the finding is created; the full value is kept only in memory, for deduplication, and never reaches an output path.
- **Alternatives**: running gitleaks as a binary (a second runtime, platform builds, hundreds of rules tuned for repositories rather than bundles); probing keys against provider APIs (forbidden by FR-008).

## R9. Source maps

- **Decision**: a script's map is the last `//# sourceMappingURL=` (or legacy `//@`) comment in the file, else the `SourceMap` (or `X-SourceMap`) response header. `data:` URLs are decoded in place (an inline map still exposes source and gets the same finding). Remote maps are fetched only on the same origin, at most 10, capped at 10 MB each. A response counts as a source map when it parses as JSON with `version: 3` and either `mappings` or `sections`. `sourcesContent` (including in `sections`) is scanned for secrets.
- **Rationale**: follows only references the site itself publishes (FR-006); a JSON shape check avoids reporting HTML 404 pages served with status 200.
- **Alternatives**: requesting `<script>.map` for every script (the most common real-world leak, but explicitly forbidden by the spec).

## R10. Header and TLS rules

- **CSP**: taken from the `Content-Security-Policy` header; a `<meta http-equiv>` CSP counts for presence but never for `frame-ancestors` (browsers ignore it there). `Content-Security-Policy-Report-Only` does not count. Weak means `script-src` (or `default-src` when there is no `script-src`) contains `'unsafe-inline'` without a nonce or hash, or a bare `*`.
- **HSTS**: only read on HTTPS responses; `max-age` below 15768000 or missing header gives a finding.
- **Framing**: pass when the header CSP has `frame-ancestors` or `X-Frame-Options` is `DENY` or `SAMEORIGIN` (case-insensitive).
- **nosniff, Referrer-Policy**: exact value check; `unsafe-url` is weak.
- **HTTPS redirect**: one GET to `http://<host>/<path>` with redirects off. Pass when the status is 301, 302, 307 or 308 with an `https:` Location, or when nothing answers (connection refused or timeout). Plain HTTP on a non-default HTTPS port is skipped ("non-default port").
- **TLS**: certificate errors come from Node's verification with the bundled CA store (`authorizationError`: expired, not yet valid, self-signed, unknown issuer, host name mismatch) → critical. Days to expiry from `valid_to`. Protocol from `socket.getProtocol()`.
- **Rationale**: matches the spec's scenarios and the rules used by the MDN HTTP Observatory, which the site itself already passes at A+.

## R11. Time budget and concurrency

- **Decision**: one scan-wide `AbortController` set to 28 s, giving 2 s for checks and output within the 30 s limit (FR-031). Each request also has its own 10 s timeout. A small in-house queue runs at most 4 requests at a time (FR-009). When the scan-wide budget fires, unfinished fetches are listed as skipped ("time budget") and the scan is marked partial.
- **Order**: page → (HTTP redirect check in parallel) → HTML scripts → imports → maps. The highest-value fetches come first, so a partial scan still has them.
- **Alternatives**: `p-limit` (one more dependency for 15 lines of code).

## R12. Testing approach

- **Decision**:
  - **Unit** (Vitest 4.1.12, the version metricseagle-web uses; 5.1.0 needs Node ≥ 22.12): detectors, placeholder filter, masking, header rules, scoring, ordering, output formatting.
  - **Integration**: the scanner core runs in-process against fixture servers on `127.0.0.1` (HTTP and HTTPS) built with `node:http`/`node:https`. Certificates are generated per test run with `@peculiar/x509` 3.1.0 (dev only): a throwaway test CA, a valid leaf, an expired leaf, a not-yet-valid leaf, a wrong-host leaf, a self-signed leaf, and one expiring in 10 days. Nothing key-like is committed. The core accepts an injected `connectTo` map (host:port → 127.0.0.1:port) and extra CA certificates, so fixtures can use public-looking names such as `shop.example.test` and default ports.
  - **End-to-end** (Constitution VI): the packed tarball (`npm pack`) is installed offline from the pnpm store into a temp prefix (`scripts/install-packed.mjs`) and run as a child process with the test runner's own Node (`process.execPath`) against the same fixtures. Concurrency (FR-009) is measured inside the CLI process by a preloaded hook (`tests/e2e/inflight-recorder.cjs`); the server cannot measure it exactly because it sees the next request before it finishes writing the previous response. The child gets the test CA through `NODE_EXTRA_CA_CERTS` and the port mapping through `METRICSEAGLE_SCAN_CONNECT_TO` (see [contracts/cli.md](./contracts/cli.md)). Every fixture server logs every request; tests assert that the log equals the allowed set (SC-004). A second e2e job scans the live demo app and checks a known expected report.
- **Rationale**: real sockets and real TLS test what users get, including certificate handling and wire sizes, without depending on third-party sites or DNS. Generating certificates at test time keeps Constitution VIII clean.
- **Alternatives**: mocking `node:https` (cannot test TLS behaviour); `nip.io`/`localtest.me` names (external DNS, flaky in CI); committing test keys (harmless, but noisy for secret scanners and against the spirit of VIII).

## R13. Output and the closing link

- **Decision**: plain ANSI colours written by hand, enabled only when stdout is a TTY and `NO_COLOR` is unset (FR-027). The closing link is `https://metricseagle.com/?ref=scan#offers`, the Offers section that holds the Production check (`src/components/Offers.astro`, `id="offers"`).
- **Rationale**: no colour library is needed for five colours. `ref=scan` is a static string the user's browser sends only if they click; the CLI itself sends nothing (FR-005).
- **Alternatives**: `chalk`/`picocolors` (a dependency for trivial work); linking straight to Cal.com (the spec asks for metricseagle.com).

## R14. Packaging, publishing and supply chain

- **Decision**:
  - Package name `metricseagle`, unscoped. Checked 2026-11-09: **not yet taken on npm**. Reserve it with the first release.
  - `bin: { "metricseagle": "dist/cli.js" }`, `"type": "module"`, `files: ["dist", "README.md", "LICENSE"]`.
  - Built with `tsc` only (TypeScript 6.0.3). **Changed 2026-11-09 (R1 risk confirmed)**: typescript-eslint 8.72.1 supports TypeScript `>=4.8.4 <6.1.0`, so TypeScript 7 would leave lint without a parser. 6.0.3 matches metricseagle-web.
  - Exactly 3 runtime dependencies, pinned exactly: `htmlparser2` 12.0.0, `es-module-lexer` 3.0.4, `tldts` 7.4.19.
  - Published from GitHub Actions with npm trusted publishing (OIDC) and `--provenance`, so no npm token exists anywhere.
  - Each release attaches an SBOM made with `npm sbom --sbom-format cyclonedx`.
  - Renovate opens dependency PRs.
- **Rationale**: 3 small pinned dependencies keep `npx` fast and the review surface small. Trusted publishing removes the only credential this feature would need (Constitution VIII). Provenance and an SBOM are the npm equivalents of the constitution's signing and SBOM rules for images.
- **Risk**: typescript-eslint's type-aware rules depend on the TypeScript compiler API. If they don't support TS 7, lint uses non-type-aware rules; type safety still comes from `tsc --noEmit`.
- **Repository**: the code lives in `metricseagle/metricseagle-toolkit`. The repo name `metricseagle` is held by the pre-pivot project, so repo and package names differ (decided 2026-11-09; needs the constitution PATCH amendment that names the toolkit repository).
- **Alternatives**: a scoped name `@metricseagle/cli` (`npx metricseagle` then needs the scope; it breaks the owner-mandated command); a classic npm token in GitHub secrets (allowed, but OIDC is strictly safer).
