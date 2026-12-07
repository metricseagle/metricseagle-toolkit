# metricseagle

The MetricsEagle toolkit. The first command checks a live site from the outside, the way any visitor's browser sees it:

```bash
npx metricseagle scan https://your-app.com
```

Only scan sites you own or have permission to test.

## What `scan` checks

| Check            | What it looks for                                                                                                                                                      | Worst severity |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Secrets          | OpenAI, Anthropic, Stripe secret and restricted, Supabase `service_role` / `sb_secret_`, and AWS keys in inline scripts, same-origin JavaScript and source map sources | critical       |
| TLS certificate  | Expired, not yet valid, wrong host, self-signed or untrusted certificate; expiry within 30 days                                                                        | critical       |
| TLS protocol     | A connection below TLS 1.2                                                                                                                                             | high           |
| HTTPS redirect   | Plain HTTP that does not redirect to HTTPS                                                                                                                             | high           |
| Page status      | The page returns 4xx or 5xx                                                                                                                                            | high           |
| Source maps      | Source maps the site references and serves publicly                                                                                                                    | high           |
| Security headers | Content-Security-Policy, Strict-Transport-Security, framing protection, `X-Content-Type-Options`, Referrer-Policy                                                      | medium         |
| Supabase RLS     | A Supabase URL and public key: a reminder to enable Row Level Security (no request is sent to Supabase)                                                                | info           |
| Response time    | Time to first byte above 800 ms (low) or 2 s (medium)                                                                                                                  | medium         |
| Page weight      | HTML plus same-origin JavaScript above 1 MB (low) or 3 MB (medium)                                                                                                     | medium         |

The score starts at 100 and loses 30 per critical, 15 per high, 7 per medium and 3 per low finding. Any critical finding caps it at 40.

### What it does not do

- It reads one page: the URL you give it. It does not crawl, log in, or run JavaScript, so scripts that are only added at runtime are not seen.
- It requests only the page (and its redirects), the same URL over plain HTTP, the same-origin scripts the page references, their static imports one level deep, and the source maps those scripts reference. It never requests guessed paths such as `/.env`, `/robots.txt` or `<script>.map`, and never fetches third-party scripts.
- It never tests a key it finds against the provider, and never contacts Supabase, Stripe, OpenAI, AWS or anyone else.
- It sends no data to MetricsEagle or anyone else: no telemetry, no crash reports, no update checks. Requests carry `User-Agent: metricseagle-scan/<version> (+https://metricseagle.com)` and no cookies or credentials.
- It never prints a full secret: at most the first 4 and last 4 characters.

A scan finishes within 30 seconds. At most 4 requests are open at a time, each with a 10-second timeout; it fetches at most 50 scripts and 10 source maps of up to 10,000,000 bytes each. When a limit or the time budget is reached, the report is marked partial.

## Output

The default output is a report for people: score, findings from most to least severe with a one-line fix each, passed and skipped checks, and timings.

### `--json` for CI

```bash
npx metricseagle@0.1.1 scan https://staging.example.com --json > scan.json
```

Standard output holds exactly one JSON document; the authorization notice and errors go to standard error. The shape is documented in [`specs/002-scan-command/contracts/scan-report.schema.json`](specs/002-scan-command/contracts/scan-report.schema.json) (`formatVersion` 1). It includes every finding, every check with its status, and every URL the tool requested.

| Exit code | Meaning                                                                                            |
| --------- | -------------------------------------------------------------------------------------------------- |
| 0         | Scan completed (possibly partial), no critical finding                                             |
| 1         | Scan completed (possibly partial), at least one critical finding                                   |
| 2         | Scan could not run: invalid input, page unreachable, redirect to another domain, or internal error |

GitHub Actions example (pin an exact version):

```yaml
- name: Outside-in scan
  run: npx --yes metricseagle@0.1.1 scan "${{ vars.STAGING_URL }}" --json > scan.json
- uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
  if: always()
  with:
    name: metricseagle-scan
    path: scan.json
```

## Requirements

Node.js 20.19 or later.

## Environment variables

| Variable                       | Effect                                                                                                                                                                                                                                                |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NO_COLOR`                     | Turns off colour. Colour is also off when output is not a terminal.                                                                                                                                                                                   |
| `METRICSEAGLE_SCAN_CONNECT_TO` | Testing aid, like curl's `--connect-to`: comma-separated `host:port:addr:port` entries that send connections for `host:port` to `addr:port`. The URL, `Host` header and TLS server name stay the same. The CLI says on standard error when it is set. |

## Development

```bash
pnpm install
pnpm lint && pnpm typecheck
pnpm test:unit
pnpm test:integration
pnpm test:e2e      # builds, packs and installs the tarball, then runs it against local fixture sites
```

The spec, plan and tasks are in [`specs/002-scan-command/`](specs/002-scan-command/). The project constitution is in [`.specify/memory/constitution.md`](.specify/memory/constitution.md), a copy of the canonical one in `metricseagle/metricseagle-constitution`.

## Licence

[Apache License 2.0](LICENSE).
