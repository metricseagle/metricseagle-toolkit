# Data Model: `metricseagle scan <url>`

**Feature**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md)

Nothing is stored. These are the in-memory shapes of one scan; the JSON report ([contracts/scan-report.schema.json](./contracts/scan-report.schema.json)) is their serialised form, with field names in `camelCase`.

## Scan

| Field | Type | Rules |
| --- | --- | --- |
| `requestedUrl` | string | As typed, after adding `https://` when the scheme is missing (FR-002). Only `http:` and `https:` are accepted; anything else exits 2. |
| `finalUrl` | string \| null | URL of the page after redirects (max 5). Null when the page could not be reached. |
| `origin` | string \| null | Scheme, host and port of `finalUrl`; defines "same origin" (research R6). |
| `local` | boolean | Local target per research R7. |
| `startedAt` | ISO 8601 string | |
| `durationMs` | integer | |
| `partial` | boolean | True when the 28 s budget fired or a fetch limit (50 scripts including imports, 10 maps, 10,000,000 bytes per file) was hit. |
| `score` | integer 0–100 | See Scoring. |
| `findings` | Finding[] | Sorted: severity (critical → info), then check order, then first location. |
| `checks` | CheckResult[] | One per check in check order, always all of them (FR-019). |
| `requests` | FetchedResource[] | Every request sent, in send order. |
| `error` | ScanError \| null | Set only when exit code is 2. |

**State**: `created → fetching-page → (page failed or redirected off-domain → error) | fetching-assets → checking → done`. The budget can move `fetching-assets` straight to `checking` with `partial = true`.

## Check

A fixed, ordered list. The `id` is stable and part of the JSON contract.

| Order | `id` | Spec |
| --- | --- | --- |
| 1 | `secrets` | US1, FR-012, FR-014 |
| 2 | `tls-certificate` | US3 sc. 6–7 |
| 3 | `tls-protocol` | US3 sc. 7 |
| 4 | `https-redirect` | US3 sc. 5, 8 |
| 5 | `page-status` | Edge Cases |
| 6 | `source-maps` | US4 |
| 7 | `header-csp` | US3 sc. 1 |
| 8 | `header-hsts` | US3 sc. 2 |
| 9 | `header-framing` | US3 sc. 3 |
| 10 | `header-nosniff` | US3 sc. 4 |
| 11 | `header-referrer-policy` | US3 sc. 4 |
| 12 | `supabase-rls` | FR-013 |
| 13 | `ttfb` | US6 sc. 1 |
| 14 | `page-weight` | US6 sc. 2 |

## CheckResult

| Field | Type | Rules |
| --- | --- | --- |
| `id` | Check id | |
| `status` | `"passed"` \| `"failed"` \| `"skipped"` | `failed` iff at least one finding has this `check`. |
| `reason` | string \| null | Required when `skipped` (for example `local target`, `not an HTML page`, `non-default port`, `time budget`). |
| `measured` | object \| null | `ttfb`: `{ ms }`; `page-weight`: `{ bytes, htmlBytes, scriptBytes, scriptsCounted }`; `tls-certificate`: `{ daysToExpiry }`; `tls-protocol`: `{ protocol }`. Shown even when passed (US6 sc. 1). |

## Finding

| Field | Type | Rules |
| --- | --- | --- |
| `check` | Check id | |
| `rule` | string | Stable sub-id, for example `stripe-live-secret`, `csp-missing`, `csp-unsafe-inline`, `cert-expired` (research R8, R10). |
| `severity` | `"critical"` \| `"high"` \| `"medium"` \| `"low"` \| `"info"` | Exactly one (FR-020). |
| `title` | string | One line, no newline, ≤ 80 characters (FR-025). |
| `fix` | string | Exactly one sentence, ≤ 160 characters, starts with a verb (FR-025). |
| `evidence` | string \| null | Masked `first4…last4` for secrets (FR-010); header value or measured value otherwise. Never a full secret. |
| `locations` | Location[] | At least one for secrets and source maps; may be empty for header checks. |

**Dedup**: secrets by exact value, source maps by map URL; one finding per value or URL, all locations merged (US1 sc. 4).

## Location

| Field | Type | Rules |
| --- | --- | --- |
| `url` | string | Page, script or map URL. `data:` maps use the URL of the script that holds them. |
| `line` | integer \| null | 1-based. |
| `column` | integer \| null | 1-based. |
| `originalSource` | string \| null | Path from the map's `sources` when found in `sourcesContent`. |

## FetchedResource

| Field | Type | Rules |
| --- | --- | --- |
| `url` | string | |
| `method` | `"GET"` \| `"HEAD"` | Only these (FR-007). |
| `purpose` | `"page"` \| `"redirect"` \| `"http-check"` \| `"script"` \| `"import"` \| `"source-map"` | Every request has one; SC-004 checks that no other purpose exists. |
| `status` | integer \| null | Null on network error or timeout. |
| `wireBytes` | integer | Body bytes as received (before decompression). |
| `ttfbMs` | integer \| null | |
| `truncated` | boolean | True when the 10 MB cap cut the body. |
| `error` | string \| null | |

## ScanError

| Field | Type | Rules |
| --- | --- | --- |
| `code` | `"invalid-url"` \| `"invalid-arguments"` \| `"unreachable"` \| `"offsite-redirect"` \| `"internal"` | |
| `message` | string | One line, readable by a human. |

## Scoring (FR-021, FR-022)

```text
raw   = 100 − 30·critical − 15·high − 7·medium − 3·low
score = max(0, raw)
if critical > 0: score = min(score, 40)
```

Skipped checks add nothing. Info findings add nothing. Inputs are only the findings, which are deterministic for a given site state (FR-023).
