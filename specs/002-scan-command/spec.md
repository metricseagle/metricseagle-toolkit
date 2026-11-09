# Feature Specification: `metricseagle scan <url>`

**Feature Branch**: `002-scan-command`

**Created**: 2026-11-09

**Status**: Approved 2026-11-09 (FR-012/FR-013 extended to `sb_secret_`/`sb_publishable_` keys during planning, approved with the rest)

**Input**: User description: "Feature: `npx metricseagle scan <url>`, the first command of the metricseagle npm package (TypeScript, Node 20+). Passive outside-in checks of a live site, fetching only the page and the same-origin JavaScript it loads: secrets in client JS (OpenAI, Anthropic, Stripe secret, Supabase service_role, AWS keys), Supabase URL + anon key as an RLS reminder (no probing), public source maps, security headers (CSP, HSTS, frame-ancestors/X-Frame-Options, nosniff, Referrer-Policy), HTTPS redirect and TLS, response time and page weight. Output: score out of 100, ranked findings with a one-line fix each, and a closing line linking to the Production check on metricseagle.com. Flags: --json for CI, non-zero exit on critical findings. Must not upload anything or send telemetry, must not request guessed paths, and prints a notice to scan only sites you own or may test. Must finish in under 30 seconds for a typical site. Timebox: 5 working days."

**Owner-mandated constraints**: the package name (`metricseagle`), the run form (`npx metricseagle scan <url>`), the runtime (TypeScript on Node 20+) and the 5-working-day timebox come from the feature description. They are fixed constraints, not open design choices. Everything else in this spec is written as behaviour.

**Repository note**: this command ships in the toolkit repository, `metricseagle/metricseagle-toolkit` (the name `metricseagle` belongs to the pre-pivot project; the npm package is still `metricseagle`). The spec was drafted in metricseagle-web because the toolkit repository is not checked out yet. It moves there with the first toolkit commit, and the toolkit copy then becomes the source of truth (Constitution VI).

## Overview

`scan` is the first thing a founder can run without talking to us. It looks at a live site the way any visitor's browser would, finds the production risks that can be seen from outside (leaked secret keys, exposed source, missing security headers, broken HTTPS, a slow or heavy page), and turns them into a score and a short, ranked fix list. It sends nothing to us. The last line points to the paid Production check for the risks that can only be found inside the repository.

**Goal**: a founder runs one command against their own site and, in under 30 seconds, knows whether something is seriously wrong and what to fix first.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Founder finds a leaked secret key before someone else does (Priority: P1)

A founder whose app was built with an AI coding tool runs `npx metricseagle scan https://their-app.com`. The tool fetches the page and the JavaScript the page loads from the same site, and finds a live Stripe secret key bundled into the client code. It reports the finding as critical, shows where it was found with the key masked, and gives a one-line fix ("Rotate this key in the Stripe dashboard now, then move it to a server-only environment variable").

**Why this priority**: a secret key in client code is the most damaging and most common outside-visible mistake in AI-built apps. It is the main reason to run the tool, and on its own it is a viable product.

**Independent Test**: serve a fixture site whose bundle contains a planted (fake, correctly shaped) key of each supported type. Run the scan and confirm that each key is reported as a critical finding with its location, that no full key value appears in the output, and that the command exits with the "critical findings" exit code.

**Acceptance Scenarios**:

1. **Given** a site whose same-origin JavaScript contains a key matching an OpenAI, Anthropic, Stripe live secret or restricted, or AWS secret access key pattern, **When** the user runs `scan <url>`, **Then** each key is reported as a **critical** finding naming the provider, the file URL and line where it was found, a masked value (first 4 and last 4 characters at most), and a one-line fix that starts with rotating the key.
2. **Given** a site whose JavaScript contains a Supabase key that decodes to the `service_role` role, **When** the scan runs, **Then** it is reported as **critical** with the fix "Rotate the service_role key in Supabase and never ship it to the browser; use the anon key client-side."
3. **Given** a site whose JavaScript contains a Supabase project URL and a key that decodes to the `anon` role, **When** the scan runs, **Then** it reports an **info** finding reminding the user that the anon key is public by design and that every table needs Row Level Security. The tool sends **no** request to the Supabase project.
4. **Given** the same key appears in several files, **When** the scan runs, **Then** it is reported once, with every location listed.
5. **Given** any critical finding, **When** the scan finishes, **Then** the process exits with code 1.
6. **Given** a site with no secrets, **When** the scan runs, **Then** no secret finding is reported and the secret check is listed as passed.

---

### User Story 2 - Founder gets a score and a ranked fix list (Priority: P1)

The founder reads a single screen of output: the authorization notice, the target scanned, a score out of 100, findings ordered from most to least severe, each with one line saying what to do, a list of checks that passed, and a closing line linking to the Production check on metricseagle.com.

**Why this priority**: the score and the ranked list are what make the findings actionable and shareable. Without them the tool is a pile of warnings.

**Independent Test**: scan fixture sites with known header, TLS and redirect configurations and compare the output to expected snapshots (order, severities, score, closing line).

**Acceptance Scenarios**:

1. **Given** any run, **When** the command starts, **Then** before any request is sent it prints a notice: "Only scan sites you own or have permission to test." The notice goes to standard error, so it never mixes with JSON output.
2. **Given** a completed scan, **When** results are printed, **Then** they show the final URL scanned, the score out of 100, findings sorted by severity (critical, high, medium, low, info) and then by check order, each with a title and a one-line fix, a list of passed checks, a list of skipped checks with reasons, the total time taken, and a closing line linking to the Production check on metricseagle.com.
3. **Given** a site with no findings at all, **When** the scan finishes, **Then** the score is 100 and the closing line still appears.
4. **Given** the same site in the same state, **When** it is scanned twice, **Then** both runs give the same score and the same findings, apart from timing values.

---

### User Story 3 - Founder checks security headers, HTTPS and TLS (Priority: P2)

The scan reads the response headers and connection details of the page and reports what is missing or weak: Content-Security-Policy, Strict-Transport-Security, framing protection (`frame-ancestors` in the CSP or `X-Frame-Options`), `X-Content-Type-Options: nosniff`, Referrer-Policy, whether plain HTTP redirects to HTTPS, and whether the TLS certificate is valid and not about to expire.

**Why this priority**: these are cheap to fix and visible to anyone, but they rarely cause an incident on their own, so they rank below leaked secrets.

**Independent Test**: serve fixture responses with each header present, absent and weak, plus an HTTP listener that does or does not redirect. Confirm each produces the expected finding or pass.

**Acceptance Scenarios**:

1. **Given** a response without a Content-Security-Policy header, **When** the scan runs, **Then** a **medium** finding is reported. A CSP that allows `'unsafe-inline'` scripts without a nonce or hash, or allows any source with `*`, gets a **low** finding.
2. **Given** an HTTPS response without Strict-Transport-Security, or with a `max-age` below 15768000 seconds (6 months), **When** the scan runs, **Then** a **medium** finding is reported.
3. **Given** a response with neither `frame-ancestors` in its CSP nor an `X-Frame-Options` header of `DENY` or `SAMEORIGIN`, **When** the scan runs, **Then** a **medium** finding is reported.
4. **Given** a response without `X-Content-Type-Options: nosniff`, or without a Referrer-Policy header (or with `unsafe-url`), **When** the scan runs, **Then** a **low** finding is reported for each.
5. **Given** an HTTPS target, **When** the scan requests the same host and path over plain HTTP, **Then** a response that does not redirect to HTTPS is a **high** finding. If nothing answers on plain HTTP, the check passes.
6. **Given** an HTTPS target whose certificate is expired, not yet valid, self-signed, or does not match the host name, **When** the scan runs, **Then** a **critical** finding is reported. The scan still continues (without trusting the connection for anything else) so the rest of the report is produced.
7. **Given** a valid certificate that expires within 14 days, **When** the scan runs, **Then** a **high** finding is reported; within 30 days, a **low** finding. A connection negotiated below TLS 1.2 is a **high** finding.
8. **Given** a target given as plain `http://` with a public host name, **When** the scan runs, **Then** it scans the URL as given and reports "Site served over plain HTTP" as **high** unless the HTTP response redirects to HTTPS, in which case it follows the redirect and scans the HTTPS page.

---

### User Story 4 - Founder sees exposed source maps (Priority: P2)

The scan notices when the site's JavaScript points to a source map and that map is publicly downloadable, which exposes the original source code. It also scans the map's embedded source for secrets.

**Why this priority**: public source maps make every other weakness easier to find and often contain secrets that minified bundles hide, but they are not themselves a breach.

**Independent Test**: serve a fixture bundle with a `sourceMappingURL` comment pointing to a reachable map that embeds a planted key, plus one pointing to a missing map.

**Acceptance Scenarios**:

1. **Given** a same-origin script whose last line holds a `sourceMappingURL` comment, or whose response has a `SourceMap` header, pointing to a same-origin map that returns a valid source map, **When** the scan runs, **Then** a **high** finding "Public source maps" is reported, listing the map URLs (deduplicated), with the fix "Stop uploading .map files to production, or restrict them to your error tracker."
2. **Given** a reachable map that embeds original sources, **When** the scan runs, **Then** those sources are checked for secrets as in User Story 1, and the reported location names the original file inside the map.
3. **Given** a referenced map that returns an error or is not a source map, **When** the scan runs, **Then** no source map finding is reported for it.
4. **Given** a script with no source map reference, **When** the scan runs, **Then** the tool does not request `<script>.map` or any other guessed path.

---

### User Story 5 - CI pipeline fails the build on critical findings (Priority: P2)

A developer adds `npx metricseagle scan https://staging.example.com --json` to their CI pipeline. The pipeline parses the JSON, stores it as an artifact, and fails when the command exits with code 1.

**Why this priority**: CI use turns a one-off check into a habit and is the natural bridge to the rest of the toolkit, but a founder gets value from the terminal output first.

**Independent Test**: run the scan with `--json` against the fixture sites and validate the output against the published JSON shape; check exit codes for clean, critical, unreachable and off-domain-redirect targets.

**Acceptance Scenarios**:

1. **Given** `--json`, **When** the scan finishes, **Then** standard output contains exactly one JSON document and nothing else; the authorization notice and any progress go to standard error.
2. **Given** `--json`, **When** the document is read, **Then** it contains: a format version, tool version, the URL requested and the final URL, start time and duration, score, counts per severity, each finding (stable check identifier, severity, title, fix, masked evidence, locations), the list of passed and skipped checks with reasons, the list of every URL the tool requested, and the Production check link.
3. **Given** a scan with no critical findings, **When** it finishes, **Then** the exit code is 0, even when there are high or lower findings.
4. **Given** a target that cannot be reached at all (DNS failure, connection refused, timeout on the page itself) an invalid URL or argument, or a page that redirects to another domain, **When** the command runs, **Then** it prints a clear error and exits with code 2, and with `--json` it still prints a JSON document whose error field explains why.

---

### User Story 6 - Founder sees response time and page weight (Priority: P3)

The scan reports how long the server took to send the page and how heavy the page and its same-origin JavaScript are, and flags values that will hurt users.

**Why this priority**: useful context and an easy win, but not a safety issue.

**Independent Test**: serve fixture pages with delayed responses and oversized bundles and check the thresholds.

**Acceptance Scenarios**:

1. **Given** the page's time to first byte is above 800 ms, **When** the scan runs, **Then** a **low** finding is reported; above 2 seconds, **medium**. The measured value appears in the output either way. Time to first byte runs from the start of the final page request, including DNS lookup, connection and TLS setup, to the first byte of the response headers.
2. **Given** the transferred size of the HTML plus same-origin JavaScript is above 1 MB (1,000,000 bytes), **When** the scan runs, **Then** a **low** finding is reported; above 3 MB (3,000,000 bytes), **medium**. The output states that third-party scripts, images, fonts and styles are not counted.

---

### Edge Cases

- **Redirects on the page**: the tool follows up to 5 redirects for the page. The final URL's origin becomes the "same origin" for the rest of the scan (for example www to apex). If a redirect leaves the registrable domain the user gave (for example to a login provider), the tool sends no request to the other site, prints "Redirects to <host>, which is outside <domain>; scan a page that does not require sign-in", and exits with code 2 (error code `offsite-redirect`).
- **Third-party and cross-origin scripts**: listed by URL as "not fetched (other origin)" in the passed/skipped section; never requested.
- **Scripts added by JavaScript at runtime**: not discovered, since the tool does not execute JavaScript. The skipped section says so. Scripts referenced in the HTML through `<script src>` and `<link rel="modulepreload">`, plus same-origin static `import` statements found in those scripts (one level deep), are fetched.
- **Inline scripts** in the HTML are scanned for secrets like external ones; their location is the page URL and line.
- **Very large sites**: at most 50 same-origin scripts (imported chunks included) and 10 source maps are fetched, each capped at 10 MB (10,000,000 bytes). Anything beyond is listed as skipped with the reason, and the report says the scan was partial.
- **Time budget**: each request has a 10-second timeout and the whole scan has a 30-second budget. When the budget runs out, the tool stops fetching, reports what it has, marks the remaining items skipped and says the result is partial. The score is still computed from what was checked.
- **Non-HTML target** (an API endpoint returning JSON, a file download): header, HTTPS and TLS checks run; script and source map checks are skipped with the reason "not an HTML page".
- **Error status on the page** (4xx, 5xx): reported as a **high** finding "Page returned <status>"; header checks still run on that response; the scan continues if the body is HTML.
- **localhost, private IP addresses and `.local` hosts**: allowed (developers scan their own dev server). HTTPS redirect, HSTS and certificate checks are skipped for them with the reason "local target", and they do not lower the score.
- **Fake-looking keys**: values that match a pattern but are obvious placeholders (for example `sk_live_xxxxxxxx`, `YOUR_KEY_HERE`, all one repeated character) are not reported. Stripe test-mode secret keys (`sk_test_`) are reported as **high**, not critical. An AWS access key ID with no secret access key found nearby is **high**; together with one, **critical**.
- **Publishable keys** (Stripe `pk_`, Supabase anon, Firebase web config) are not reported as leaks, apart from the Supabase RLS reminder.
- **Compressed and encoded responses**: scanned after decompression; transferred size counts the bytes on the wire.
- **Output to a non-terminal**: no colours or progress animation when standard output is not a terminal, or when `NO_COLOR` is set.

## Requirements *(mandatory)*

### Functional Requirements

**Command and arguments**

- **FR-001**: The tool MUST be runnable as `npx metricseagle scan <url>` with no installation step and no configuration file.
- **FR-002**: The tool MUST accept a URL with or without a scheme; with no scheme it MUST assume `https://`.
- **FR-003**: The tool MUST support `--json` (machine-readable output, see FR-030), `--help` and `--version`, and MUST reject unknown flags with exit code 2.

**Safety and privacy**

- **FR-004**: Before sending any request, the tool MUST print to standard error: "Only scan sites you own or have permission to test." It MUST print this on every `scan` run, including with `--json`. `--help` and `--version` send no request and do not print it.
- **FR-005**: The tool MUST NOT send any data to metricseagle.com, Etalon Systems or any other party: no telemetry, no crash reports, no update or version checks, no uploads of results. The only network requests it makes are those listed in FR-006 to FR-009.
- **FR-006**: The tool MUST request only: the target URL and the redirects it returns; the same host and path over plain HTTP for the redirect check (HTTPS targets only); same-origin scripts referenced by the page as described in Edge Cases; source maps referenced by those scripts (`sourceMappingURL` comment or `SourceMap` header) on the same origin. It MUST NOT request guessed or well-known paths (for example `/.env`, `/robots.txt`, `/.git/`, `<script>.map` without a reference) and MUST NOT crawl other pages.
- **FR-007**: The tool MUST use only read requests (GET, or HEAD where enough) and MUST NOT submit forms, send credentials, cookies (including any the site sets during the scan), or request bodies.
- **FR-008**: The tool MUST NOT send any request to a detected third-party service (Supabase, Stripe, OpenAI, AWS or other) to test a key or probe access.
- **FR-009**: The tool MUST send at most 4 requests at a time to the target and identify itself with a user agent of the form `metricseagle-scan/<version>` that contains no personal data.
- **FR-010**: The tool MUST never print, store or include in JSON a full secret value; evidence MUST be masked to at most the first 4 and last 4 characters.
- **FR-011**: The tool MUST NOT write any file unless the user redirects its output themselves.

**Checks**

- **FR-012**: Secret detection MUST cover, in HTML inline scripts, same-origin JavaScript and embedded source map sources: OpenAI API keys, Anthropic API keys, Stripe live secret and restricted keys (critical), Stripe test secret keys (high), Supabase secret keys: tokens whose payload role is `service_role` or keys of the newer `sb_secret_` form (critical), AWS access key IDs (high alone, critical together with a secret access key in the same file).
- **FR-013**: When a Supabase project URL and a public key (a token whose role is `anon`, or a `sb_publishable_` key) are both found, the tool MUST report one **info** finding reminding the user to enable Row Level Security on every table, and MUST NOT contact the project.
- **FR-014**: The tool MUST discard pattern matches that are obvious placeholders (see Edge Cases) and MUST report each distinct secret once with all its locations.
- **FR-015**: Public source maps MUST be detected and handled as described in User Story 4.
- **FR-016**: Security headers MUST be checked as described in User Story 3, scenarios 1 to 4.
- **FR-017**: The HTTPS redirect, TLS certificate validity, certificate expiry and TLS protocol version MUST be checked as described in User Story 3, scenarios 5 to 8.
- **FR-018**: Time to first byte for the page and the transferred size of the HTML plus fetched same-origin JavaScript MUST be measured and reported as described in User Story 6.
- **FR-019**: Every check MUST end in exactly one state: finding(s), passed, or skipped with a reason.

**Severity and score**

- **FR-020**: Every finding MUST carry exactly one severity: critical, high, medium, low or info.
- **FR-021**: The score MUST start at 100 and subtract 30 per critical, 15 per high, 7 per medium and 3 per low finding (info subtracts nothing), with a floor of 0. If any critical finding exists, the score MUST be at most 40.
- **FR-022**: Skipped checks MUST NOT change the score, and a partial scan MUST be labelled partial wherever the score is shown.
- **FR-023**: The same site state MUST produce the same findings and score on repeated runs, timing values aside.

**Output**

- **FR-024**: The human-readable output MUST show, in this order: target and final URL, score out of 100 (with "partial" if applicable), findings sorted by severity then by check order, passed checks, skipped checks with reasons, total duration, and the closing line.
- **FR-025**: Each finding MUST have a title of at most one line and a fix of exactly one sentence that names the concrete action.
- **FR-026**: The closing line MUST read, in substance, "Outside-in checks only. For timeouts, retries, LLM spend, logging and rate limits inside your code, book a Production check:" followed by the Production check URL on metricseagle.com.
- **FR-027**: Colour and animation MUST be off when output is not a terminal or `NO_COLOR` is set.

**Exit codes and CI**

- **FR-028**: Exit code MUST be 0 when the scan completes with no critical finding, 1 when at least one critical finding exists, and 2 when the scan could not run (invalid input, page unreachable, redirect to another domain, internal error).
- **FR-029**: A partial scan (budget or limits reached) MUST still use exit codes 0 or 1 based on what was found.
- **FR-030**: With `--json`, standard output MUST contain one JSON document with the fields listed in User Story 5, scenario 2. Its shape MUST be documented, versioned, and changed only with a format version bump.

**Performance**

- **FR-031**: The scan's own duration (from the first request to the finished report, `durationMs`) MUST be at most 30 seconds, using the limits and budget described in Edge Cases. Process start-up and `npx` installation are not included.

### Key Entities

- **Scan**: one run against one target. Has the requested URL, final URL, start time, duration, partial flag, score, findings, check results and the list of requested URLs.
- **Check**: a named, stable test (for example `secrets`, `source-maps`, `header-csp`, `https-redirect`, `tls-certificate`, `ttfb`, `page-weight`). Ends as passed, skipped (with reason) or with one or more findings.
- **Finding**: the result of a failed check. Has check identifier, severity, title, one-sentence fix, masked evidence and locations.
- **Location**: where evidence was found: a URL, an optional line, and for source maps the original file name.
- **Fetched resource**: a URL the tool requested, with status, transferred size and timing. The full list is part of the JSON output so anyone can verify FR-006.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On the fixture sites, 100% of planted keys of each supported type are reported with the correct severity, and none of the documented placeholder values is reported.
- **SC-002**: Across all fixture runs, no full secret value appears anywhere in terminal or JSON output.
- **SC-003**: A scan of a typical site (one HTML page and up to 20 same-origin scripts totalling under 5 MB) finishes in under 30 seconds in 95% of runs, both on a test site with 50 ms of added latency per request and on a home broadband connection. Every scan reports `durationMs` ≤ 30000, and the process exits within 32 seconds of starting the scan.
- **SC-004**: In every fixture run, every URL the tool requested is either the target, its redirects, its plain-HTTP counterpart, a referenced same-origin script, or a referenced same-origin source map: zero other requests, and zero requests to any host other than the target's.
- **SC-005**: Exit codes are 0, 1 and 2 exactly as defined in FR-028 in 100% of the fixture cases, and `--json` output passes validation against the documented shape in 100% of them.
- **SC-006**: A first-time user goes from typing the command to reading their score and top fix in under 1 minute, with no installation or configuration.
- **SC-007**: In a check with 5 founders who scan their own site, at least 4 can say what their top fix is and why after reading the output once.
- **SC-008**: The feature, including its automated end-to-end test against the fixture sites, is merged within 5 working days of starting implementation.

## Assumptions

- The target audience is founders of AI-built apps and their developers, scanning their own production or staging sites. Their authorization is their responsibility; the tool reminds them (FR-004) but does not verify ownership.
- A "typical site" is one HTML entry page with up to 20 same-origin scripts totalling under 5 MB, served from a single origin.
- The scan covers one page only: the URL given. Other pages, authenticated areas, and scripts injected at runtime are out of scope for this version; a headless browser is not used.
- Thresholds (HSTS 6 months, TTFB 800 ms and 2 s, weight 1 MB and 3 MB, certificate 14 and 30 days) and score weights are defaults chosen from common industry practice and can be tuned later without changing the command.
- Pattern detection will produce some false positives and misses; the placeholder filter and severity split keep noise low, and the fix line always says to verify and rotate.
- The Production check page on metricseagle.com exists and has a stable URL by the time this ships (delivered by `specs/001-landing-page`).
- The command is published to npm under the `metricseagle` package name, and customers who add it to CI pin an exact version (Constitution II). The end-to-end test runs against local fixture sites, not third-party sites (Constitution VI).
- Constitution IV (10-minute happy path) and V (one stack) apply to the toolkit as a whole; `scan` works on any public site, and its Supabase checks match the supported stack.
- An AWS secret access key is only recognised when it appears within 300 characters after a keyword such as `secret` or `secretAccessKey`. A secret with no such keyword nearby leaves only the high access-key-ID finding.
- Out of scope for the 5-day timebox: configuration files, ignore lists, multiple URLs per run, SARIF or other report formats, a `--fail-on` severity flag, and any check that would require sending something other than ordinary page requests.
