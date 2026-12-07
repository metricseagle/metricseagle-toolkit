# Release Checklist: `metricseagle scan` (T064, T065)

**Feature**: [spec.md](../spec.md)

## Automated (2026-11-09)

- [x] `pnpm lint`, `pnpm typecheck`: clean
- [x] Unit 75/75, integration 45/45, e2e 36/36 on Node 24.22.2
- [x] Unit 75/75, integration 45/45, e2e 36/36 on Node 20.19.0
- [x] metricseagle.com scanned by hand: score 100/100, no findings, 0.2 s, exit 0

## Needs a published package

- [ ] SC-006: `npx metricseagle@<rc> scan <url>` from a clean machine, typing to score under 1 minute
- [x] SC-003 (2026-12-07): 10 of 10 runs of `0.1.1` against etalon.systems from the owner's machine and connection finished in 1.95 to 2.09 s, none partial. The page is smaller (27 KB) than the ~20-script page the criterion describes
- [ ] SC-007: 5 founders scan their own site; at least 4 can say their top fix and why

## Release (T065)

- [x] Owner decision (2026-11-10): **wait for launch**. Nothing is published to npm, not even a name placeholder, until the launch and licence decision
- [x] Owner decision (2026-12-07): publish under Apache-2.0 from a public repository, with staged releases (CI submits, the owner approves with 2FA)
- [x] `0.1.0` (first release, published by hand, no provenance) live on npm (2026-12-07): shasum matches `main` at 44005d5; `npx` with an empty cache on the owner's machine scanned metricseagle.com (100/100) in 2.0 s. SC-006 still needs a clean machine
- [x] npm trusted publisher configured for `metricseagle/metricseagle-toolkit`, workflow `release.yml`, `npm stage publish` only (2026-12-07)
- [x] `0.1.1` live (2026-12-07): staged by CI, approved by the owner with 2FA; provenance verified with `npm audit signatures`; SBOM attached to the GitHub release
- [x] `DEMO_APP_URL` set to `https://demo.metricseagle.com`
- [x] Demo app live at that URL and `tests/e2e/demo-expected.json` filled (T061; placeholder for now, refilled with spec 004)
