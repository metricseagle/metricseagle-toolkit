# Quickstart & Validation: `metricseagle scan <url>`

**Feature**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md) | **Contracts**: [cli.md](./contracts/cli.md), [scan-report.schema.json](./contracts/scan-report.schema.json)

This is the run-and-verify guide. Paths are in the toolkit repository, `metricseagle/metricseagle-toolkit` (see plan, Project Structure).

## Prerequisites

- Node 22.13 or later for development (pnpm 11 needs it); the CLI itself runs on Node 20.19 or later. pnpm version pinned in `package.json` `packageManager`.
- Unit and integration suites need no network; everything runs on `127.0.0.1`. e2e installs the packed tarball from the local npm cache, so it needs the registry only on a cold cache. `test:e2e:demo` needs the demo app.

## Setup

```bash
pnpm install --frozen-lockfile
pnpm build          # tsc → dist/
```

## Run it by hand

```bash
node dist/cli.js scan https://metricseagle.com            # human report
node dist/cli.js scan https://metricseagle.com --json | jq '.score, .counts'
echo $?                                                   # 0, 1 or 2
```

Expected for metricseagle.com (it passes Observatory at A+): no critical or high findings and a score of at least 90.

## Automated validation

| Command | What it proves | Spec |
| --- | --- | --- |
| `pnpm test:unit` | Detectors catch every planted key shape and drop every placeholder; masking never leaks; header, TLS and weight rules give the right severity; scoring and ordering | FR-010, FR-012–FR-014, FR-016–FR-018, FR-020–FR-023, SC-001, SC-002 |
| `pnpm test:integration` | Scanner core against fixture HTTP/HTTPS servers with generated certificates: each user story's acceptance scenarios, edge cases (redirect off-domain, non-HTML, 404/500, local target, limits, 28 s budget) | US1–US6, Edge Cases, FR-019, FR-022, FR-031 |
| `pnpm test:e2e` | Packed tarball, installed offline into a temp prefix, run as a child process against the fixtures: stdout/stderr split, notice before the first request, exit codes, JSON validates against the schema, request log equals the allowed set, no full secret in any output, timing | FR-001–FR-011, FR-024–FR-030, SC-002–SC-005 |
| `pnpm test:e2e:demo` | Scans the live demo app at `https://demo.metricseagle.com` (the `DEMO_APP_URL` repository variable) and compares checks and severities with `tests/e2e/demo-expected.json` | Constitution VI |

### Fixture sites (in `tests/fixtures/sites/`)

| Fixture | Contains | Expected |
| --- | --- | --- |
| `leaky` | One planted key per rule in R8, in an external bundle, an inline script and a map's `sourcesContent`; the same key in two files | One critical finding per key type, high for `sk_test_` and lone AWS ID, merged locations, exit 1 |
| `placeholders` | `sk_live_xxxxxxxx…`, `AKIAIOSFODNN7EXAMPLE`, `YOUR_KEY_HERE`, low-entropy strings | No secret findings, exit 0 |
| `supabase-anon` | Supabase URL + anon JWT, and `sb_publishable_` variant | One info finding, zero requests to `*.supabase.co`, exit 0 |
| `clean` | All headers correct, valid certificate, HTTP→HTTPS redirect | Score 100, exit 0 |
| `bare` | No security headers, HTTP serves content | Medium/low header findings, high HTTPS-redirect finding |
| `maps` | One referenced reachable map, one referenced missing map, one inline `data:` map, one script without reference | High finding for reachable and inline only; server log shows no `.map` request for the unreferenced script |
| `tls-*` | Expired, not-yet-valid, wrong host, self-signed, expires in 10 days | Critical ×4, high ×1; report still complete |
| `slow-heavy` | TTFB 2.5 s, 3.5 MB of same-origin JS | Medium TTFB, medium weight |
| `typical` | 1 page, 20 scripts, 5 MB total, 50 ms latency per request | Finishes in < 30 s (SC-003) |
| `hang` | Scripts that never finish responding | `durationMs` ≤ 30000 and the process exits within 32 s, with `partial: true` (FR-031) |
| `offsite-redirect` | Page redirects to another registrable domain | Exit 2 with `error.code` `offsite-redirect`, no request to the other host |

## Manual checks before release

1. Run against your own site from a clean machine with `npx metricseagle@<version> scan <url>` and time it from typing to score (SC-006, under 1 minute).
2. Run a 5-founder readability check: each founder scans their own site and says what the top fix is and why (SC-007, at least 4 of 5).
3. Confirm the closing link opens the Offers section on metricseagle.com.
