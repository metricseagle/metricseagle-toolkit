<!--
Sync Impact Report
Version change: 1.1.2 -> 1.1.3 (PATCH: toolkit repository named, no principle added or removed)
Changes:
  Scope, IV, V, Governance: the toolkit repository is metricseagle-toolkit, because the name metricseagle is held by the pre-pivot project; the npm package keeps the name metricseagle
Previous: 1.1.1 -> 1.1.2 (PATCH: canonical location clarified)
Changes in 1.1.2:
  Governance: the canonical copy lives in the dedicated metricseagle-constitution repository (the name metricseagle is held by the pre-pivot project); the toolkit repository now carries a copy like the others
Previous: 1.1.0 -> 1.1.1 (PATCH: clarifications after the 8 Nov 2026 plan change)
Changes in 1.1.1:
  Scope: shared repos are now metricseagle and metricseagle-web; metricseagle-platform joins when the parked platform work resumes
  IV and V: "product repository" renamed "toolkit repository"; rules unchanged
  Development Workflow: infrastructure-as-code now covers what we operate today (demo VPS, Hetzner firewall, Cloudflare configuration), not only Talos and Flux
  Governance: sync check applies to "the other repositories" instead of "the other two"
Previous: 1.0.0 -> 1.1.0 added paid-setup access, BYOC, pinned artifacts, CI test VMs, allowed secret stores, Distribution and Supply Chain
Follow-up: publish this file as the first commit of metricseagle/metricseagle-constitution; point the metricseagle-web sync check at it
-->

# MetricsEagle Constitution

This constitution is shared by the metricseagle-toolkit and metricseagle-web repositories; metricseagle-platform joins when the parked platform work resumes. Every spec, plan, task and change MUST comply with it.

## Core Principles

### I. Customer Data Stays on Customer Infrastructure

- Customer telemetry and data MUST stay on infrastructure the customer owns or controls.
- v0.1 MUST NOT include any ingest endpoint operated by us.
- Shipped code MUST NOT phone home. Telemetry about our own tools is off by default and only sent with explicit customer opt-in.
- No component on infrastructure we operate may receive, store or proxy customer telemetry.
- During paid setup or support, we MAY use access the customer grants (screen share or a temporary credential). That access MUST be time-limited and revocable by the customer, and nothing may be copied off the customer's infrastructure.
- A managed offering MAY operate the stack inside the customer's own cloud account (bring your own cloud), provided the customer owns the account and pays its bill, all data stays in that account, and updates are pulled by components in the customer's account rather than pushed in by us.

Rationale: Not holding customer data is the core of the product's trust promise and removes a whole class of breach, compliance and lock-in risk.

### II. Every Delivery Is a Reviewable Diff

- Every change we make to a customer's code or infrastructure MUST arrive as code or config they can read in a pull request before it runs.
- No opaque binaries, no silent in-place edits, and no downloads of unreviewed code after install.
- External artifacts (npm packages, container images) MAY be fetched only when they are pinned to an exact version or digest in the reviewed config.

Rationale: Customers can only trust what they can inspect; a PR is the unit of consent.

### III. Read-Only by Default

- Anything that touches production MUST be read-only by default.
- Any write capability MUST require an explicit, named flag or setting that is off by default and documented in the spec that introduces it.
- The MCP server MUST expose only read-only queries against production telemetry unless a spec explicitly grants and justifies otherwise.

Rationale: Coding agents acting on production must not be able to cause damage by accident.

### IV. Ten-Minute Zero-Config Happy Path

- In the metricseagle-toolkit repository, the customer happy path MUST work end to end in under 10 minutes on a fresh VPS with zero manual configuration.
- The 10-minute budget is measured by the product e2e test. Any change that breaks or lengthens the path beyond 10 minutes MUST NOT merge until fixed or until this constitution is amended.

Rationale: Time to first value decides adoption for the target avatar.

### V. One Stack Done Well

- In the metricseagle-toolkit repository, v0.1 supports exactly one target stack: Next.js/Node with Postgres or Supabase.
- Support for an additional stack MUST NOT be added until the current one meets all its acceptance criteria and the new stack has its own spec.

Rationale: One supported stack done well beats three done badly.

### VI. Spec-First, Proven by Tests

- Every feature MUST start as a spec in the repo; agents implement from the spec, never from chat. The spec remains the source of truth and is updated when reality changes.
- Every spec MUST contain acceptance criteria written as Given / When / Then.
- Every spec MUST have an automated end-to-end test: against the demo app for product features, and against the real platform or a throwaway environment for platform and website features.

Rationale: Specs keep agent work bounded; executable acceptance criteria make "done" objective.

### VII. Zero Inbound Attack Surface

- Public IP addresses of infrastructure we operate MUST have zero open inbound ports (TCP and UDP, IPv4 and IPv6), including during bootstrap and install.
- Public traffic MUST arrive only through outbound connections we initiate (Cloudflare Tunnel). All other integrations (GitOps, CI runners, registries) MUST connect outbound.
- All administrative access (talosctl, kubectl, SSH, internal UIs, the MCP server) MUST go over Tailscale, restricted by ACLs to devices tagged admin, or sit behind Cloudflare Access. No admin endpoint may be reachable from the public internet.
- Ephemeral CI test VMs are infrastructure we operate and MUST also have zero inbound ports. Tests run inside the VM and report results outbound. Each VM MUST be deleted within 60 minutes of creation, including when the test fails.
- Compliance is verified by an external full port scan returning no open ports.

Rationale: With nothing listening on the internet, there is no remote attack surface to patch, scan or defend.

### VIII. Secrets Only in Approved Stores

- No plaintext secret may ever be committed to any repository, including history.
- The only allowed secret stores are: SOPS-encrypted files in git (age keys), GitHub Actions secrets, and Cloudflare Worker secrets. Secrets in git are decrypted only in-cluster (for example by Flux) or on an authorized admin device.
- Secrets MUST NOT be passed via chat, issues, plaintext env files committed or shared outside these stores, or image layers.
- The age private key is kept offline, with exactly one backup in a separate location.

Rationale: A small, auditable set of secret stores keeps the platform rebuildable from git without leaking credentials.

## Distribution and Supply Chain

- Images MUST be published multi-arch (amd64 and arm64) and pinned by digest in deployments.
- Images MUST be signed (cosign) and published with an SBOM.
- Dependency updates arrive as pull requests (Renovate) and follow the normal review and CI rules.

## Business and Licensing Constraints

- We get paid for setup, support, managed operation in the customer's own account, and team features. We are never paid for holding customer data.
- Pricing or features that require us to store customer data on infrastructure we operate are prohibited. Reversing this is a MAJOR amendment.
- Code stays private during the build. The plan is to open the core under Apache 2.0 at launch so it keeps working if we disappear; that decision MUST be made before beta.

## Development Workflow

- Per feature: the human provides the feature description and approves spec.md before planning; the agent drafts plan.md (human reviews); the agent writes tasks.md (human cuts anything not needed for acceptance); the agent implements on its own branch.
- Commits MUST follow Conventional Commits.
- main MUST never be broken: a change merges only when CI, including its e2e test, is green.
- Any infrastructure we operate MUST be defined as code and be rebuildable from git. Today that is the demo VPS, the Hetzner firewall and the Cloudflare configuration (Pages, Worker, Tunnel, Access); later the Talos platform (OpenTofu, Talos configs, Flux manifests).

## Governance

- This constitution supersedes all other practices and guidance files. CLAUDE.md and similar files point agents here and MUST NOT contradict it.
- Every plan MUST include a Constitution Check; any violation MUST be justified in the plan's complexity tracking or the plan is rejected.
- The canonical copy lives in the metricseagle-constitution repository, which holds nothing else. Every other repository (metricseagle-toolkit, metricseagle-web, and metricseagle-platform when it resumes) carries a copy, and its CI MUST fail if its copy differs from the canonical one.
- Amendments are made by pull request to the canonical copy in metricseagle-constitution that states the version bump and rationale, then mirrored to the other repositories.
- Versioning follows semantic versioning: MAJOR for removing or redefining a principle, MINOR for adding a principle or materially expanding guidance, PATCH for clarifications.
- Compliance is reviewed at every PR review and at each milestone.

**Version**: 1.1.3 | **Ratified**: 2026-11-08 | **Last Amended**: 2026-11-09
