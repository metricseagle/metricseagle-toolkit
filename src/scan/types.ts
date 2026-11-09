// Shapes from specs/002-scan-command/data-model.md. Nothing here is persisted.

export type Severity = "critical" | "high" | "medium" | "low" | "info";

export const SEVERITY_ORDER: readonly Severity[] = ["critical", "high", "medium", "low", "info"];

export const CHECK_ORDER = [
  "secrets",
  "tls-certificate",
  "tls-protocol",
  "https-redirect",
  "page-status",
  "source-maps",
  "header-csp",
  "header-hsts",
  "header-framing",
  "header-nosniff",
  "header-referrer-policy",
  "supabase-rls",
  "ttfb",
  "page-weight",
] as const;

export type CheckId = (typeof CHECK_ORDER)[number];

export type Purpose = "page" | "redirect" | "http-check" | "script" | "import" | "source-map";

export interface Location {
  url: string;
  line: number | null;
  column: number | null;
  originalSource: string | null;
}

export interface Finding {
  check: CheckId;
  /** Stable sub-id, for example `stripe-live-secret` or `csp-missing`. */
  rule: string;
  severity: Severity;
  /** One line, at most 80 characters. */
  title: string;
  /** One sentence, at most 160 characters, starts with a verb. */
  fix: string;
  /** Masked for secrets (FR-010). Never a full secret value. */
  evidence: string | null;
  locations: Location[];
}

export type CheckStatus = "passed" | "failed" | "skipped";

export interface CheckResult {
  id: CheckId;
  status: CheckStatus;
  reason: string | null;
  measured: Record<string, unknown> | null;
}

export interface FetchedResource {
  url: string;
  method: "GET" | "HEAD";
  purpose: Purpose;
  status: number | null;
  wireBytes: number;
  ttfbMs: number | null;
  truncated: boolean;
  error: string | null;
}

export type ScanErrorCode =
  "invalid-url" | "invalid-arguments" | "unreachable" | "offsite-redirect" | "internal";

export interface ScanError {
  code: ScanErrorCode;
  message: string;
}

export interface Skipped {
  url: string;
  reason: string;
}

export interface Scan {
  requestedUrl: string;
  finalUrl: string | null;
  origin: string | null;
  local: boolean;
  startedAt: string;
  durationMs: number;
  partial: boolean;
  partialReasons: string[];
  score: number | null;
  findings: Finding[];
  checks: CheckResult[];
  requests: FetchedResource[];
  /** Resources noticed but deliberately not fetched (other origin, limits, budget). */
  skippedResources: Skipped[];
  error: ScanError | null;
}

export class ScanFailure extends Error {
  constructor(
    readonly code: ScanErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** TLS details of one connection, recorded by the HTTP client. */
export interface TlsInfo {
  authorized: boolean;
  authorizationError: string | null;
  protocol: string | null;
  validFrom: string | null;
  validTo: string | null;
}

export interface HttpResponse {
  url: string;
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
  wireBytes: number;
  ttfbMs: number;
  truncated: boolean;
  tls: TlsInfo | null;
}

/** A piece of JavaScript the scan looks at: an inline script, a fetched file or a map source. */
export interface JsSource {
  url: string;
  text: string;
  /** Line in `url` where `text` starts (1-based); 1 for whole files. */
  startLine: number;
  originalSource: string | null;
  kind: "inline" | "script" | "import" | "map-source";
}

export interface SourceMapRef {
  scriptUrl: string;
  /** Map URL; for inline `data:` maps this is the script URL. */
  mapUrl: string;
  inline: boolean;
}

export interface ScanContext {
  requestedUrl: URL;
  finalUrl: URL;
  origin: string;
  local: boolean;
  page: HttpResponse;
  isHtml: boolean;
  metaCsp: string | null;
  js: JsSource[];
  /** Same-origin script and import responses, for page weight. */
  scriptResponses: HttpResponse[];
  maps: SourceMapRef[];
  httpCheck: HttpCheckResult | null;
}

export type HttpCheckResult =
  | { kind: "skipped"; reason: string }
  | { kind: "no-answer" }
  | { kind: "response"; status: number; location: string | null };

export interface CheckOutcome {
  status: CheckStatus;
  reason?: string | null;
  measured?: Record<string, unknown> | null;
  findings?: Finding[];
}

export type Check = (ctx: ScanContext) => CheckOutcome;
