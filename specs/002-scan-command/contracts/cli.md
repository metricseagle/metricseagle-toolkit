# CLI Contract: `metricseagle scan`

**Feature**: [../spec.md](../spec.md) | **JSON shape**: [scan-report.schema.json](./scan-report.schema.json)

## Synopsis

```text
npx metricseagle scan <url> [--json]
npx metricseagle --help | -h
npx metricseagle --version | -v
npx metricseagle scan --help
```

- `<url>`: required, one value. No scheme → `https://`. Schemes other than `http`/`https` → exit 2 (`invalid-url`).
- `--json`: the report goes to stdout as one JSON document.
- Unknown flags, a missing URL, more than one URL, or an unknown command → usage message on stderr, exit 2 (`invalid-arguments`). With `--json` present, a JSON document with `error` is still printed on stdout.

## Streams

| Stream | Human mode | `--json` mode |
| --- | --- | --- |
| stderr | Authorization notice (every `scan` run, first, before any request); errors | Authorization notice (every `scan` run); errors |
| stdout | The report | Exactly one JSON document, followed by a newline; nothing else |

The authorization notice is exactly:

```text
Only scan sites you own or have permission to test.
```

Progress output (a single updating line) appears on stderr only when stderr is a TTY and `--json` is not set.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Scan completed (possibly partial); no critical finding |
| 1 | Scan completed (possibly partial); at least one critical finding |
| 2 | Scan could not run: invalid input, page unreachable, redirect to another domain (`offsite-redirect`), or internal error |

## Human report layout

```text
metricseagle scan  https://shop.example.com/  →  https://shop.example.com/
Score 31/100  (partial: time budget reached)

CRITICAL  Stripe live secret key in client JavaScript
          Rotate this key in the Stripe dashboard now, then move it to a server-only environment variable.
          sk_l…9xQa  at /assets/index-4f2a.js:1:20431
HIGH      Public source maps
          Stop uploading .map files to production, or restrict them to your error tracker.
          /assets/index-4f2a.js.map
MEDIUM    No Content-Security-Policy header
          Add a Content-Security-Policy header that limits scripts to your own origin.
INFO      Supabase anon key found: check Row Level Security
          Enable Row Level Security on every table and test each policy as an anonymous user.

Passed   tls-certificate (expires in 71 days), tls-protocol (TLSv1.3), https-redirect, …
Skipped  third-party scripts not fetched: https://js.stripe.com/v3/ …
Time     4.2 s   TTFB 312 ms   Weight 812 KB (HTML + same-origin JS)

Outside-in checks only. For timeouts, retries, LLM spend, logging and rate limits inside your code, book a Production check: https://metricseagle.com/?ref=scan#offers
```

Exact wording of titles and fixes lives in the rule table in code and is snapshot-tested; the layout above is the contract. No colour when stdout is not a TTY or `NO_COLOR` is set.

## Environment variables

| Variable | Effect |
| --- | --- |
| `NO_COLOR` | Disables colour. |
| `NODE_EXTRA_CA_CERTS` | Standard Node behaviour: extra trusted CAs. Used by the test suite. |
| `METRICSEAGLE_SCAN_CONNECT_TO` | Testing aid, same meaning as curl's `--connect-to`: comma-separated `host:port:addr:port` entries that send a connection for `host:port` to `addr:port`. The URL, `Host` header and TLS server name are unchanged. When set, the CLI prints `Note: METRICSEAGLE_SCAN_CONNECT_TO is set` on stderr. It never adds requests; it only changes where they connect. |

No other environment variable, config file or network endpoint is read.

## Request identity

Every request sends `User-Agent: metricseagle-scan/<version> (+https://metricseagle.com)`, `Accept-Encoding: gzip, deflate, br`, and no cookies, authorization headers or bodies. A cookie set by a page response is not sent back on later requests.
