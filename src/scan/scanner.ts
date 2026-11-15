// The scan pipeline: page → assets → checks (plan, research R11). No terminal I/O here.
import { performance } from "node:perf_hooks";
import { HttpClient, HttpError, parseConnectTo, type ConnectTo } from "./http-client.js";
import { Queue } from "./queue.js";
import { extractHtml, isHtmlResponse } from "./html.js";
import { findImports } from "./imports.js";
import { findMapReference, parseSourceMap } from "./sourcemaps.js";
import {
  isDefaultPort,
  isLocal,
  normaliseUrl,
  registrableDomain,
  sameRegistrableDomain,
} from "./target.js";
import { computeScore, sortFindings } from "./score.js";
import {
  CHECK_ORDER,
  ScanFailure,
  type Check,
  type CheckId,
  type CheckResult,
  type FetchedResource,
  type Finding,
  type HttpCheckResult,
  type HttpResponse,
  type JsSource,
  type Scan,
  type ScanContext,
  type Skipped,
  type SourceMapRef,
} from "./types.js";
import { secretsCheck } from "./checks/secrets.js";
import { supabaseRlsCheck } from "./checks/supabase-rls.js";
import { tlsCertificateCheck, tlsProtocolCheck } from "./checks/tls.js";
import { httpsRedirectCheck } from "./checks/https-redirect.js";
import { pageStatusCheck } from "./checks/page-status.js";
import { sourceMapsCheck } from "./checks/source-maps.js";
import {
  cspCheck,
  framingCheck,
  hstsCheck,
  nosniffCheck,
  referrerPolicyCheck,
} from "./checks/headers.js";
import { pageWeightCheck, ttfbCheck } from "./checks/performance.js";

export const MAX_SCRIPTS = 50;
export const MAX_MAPS = 10;
export const BUDGET_MS = 28_000;
export const CONCURRENCY = 4;

const notHtml =
  (check: Check): Check =>
  (ctx) =>
    ctx.isHtml ? check(ctx) : { status: "skipped", reason: "not an HTML page" };

export const CHECKS: Partial<Record<CheckId, Check>> = {
  secrets: notHtml(secretsCheck),
  "tls-certificate": (ctx) => tlsCertificateCheck(ctx),
  "tls-protocol": tlsProtocolCheck,
  "https-redirect": httpsRedirectCheck,
  "page-status": pageStatusCheck,
  "source-maps": sourceMapsCheck,
  "header-csp": cspCheck,
  "header-hsts": hstsCheck,
  "header-framing": framingCheck,
  "header-nosniff": nosniffCheck,
  "header-referrer-policy": referrerPolicyCheck,
  "supabase-rls": notHtml(supabaseRlsCheck),
  ttfb: ttfbCheck,
  "page-weight": pageWeightCheck,
};

export interface ScanOptions {
  connectTo?: ConnectTo | string;
  ca?: string[];
  budgetMs?: number;
  /** Called once, right before the first request is sent. */
  onStart?: () => void;
}

function isOk(r: HttpResponse): boolean {
  return r.status >= 200 && r.status < 300;
}

function errorScan(
  requestedUrl: string,
  startedAt: string,
  started: number,
  requests: FetchedResource[],
  code: ScanFailure["code"],
  message: string,
  finalUrl: string | null = null,
): Scan {
  return {
    requestedUrl,
    finalUrl,
    origin: null,
    local: false,
    startedAt,
    durationMs: Math.round(performance.now() - started),
    partial: false,
    partialReasons: [],
    score: null,
    findings: [],
    checks: [],
    requests,
    skippedResources: [],
    error: { code, message },
  };
}

export async function scan(input: string, options: ScanOptions = {}): Promise<Scan> {
  const startedAt = new Date().toISOString();
  const started = performance.now();
  const requests: FetchedResource[] = [];

  let requested: URL;
  try {
    requested = normaliseUrl(input);
  } catch (err) {
    if (err instanceof ScanFailure) {
      return errorScan(input, startedAt, started, requests, err.code, err.message);
    }
    throw err;
  }

  const controller = new AbortController();
  const budgetTimer = setTimeout(
    () => controller.abort(new Error("time budget")),
    options.budgetMs ?? BUDGET_MS,
  );
  const connectTo =
    typeof options.connectTo === "string"
      ? parseConnectTo(options.connectTo)
      : (options.connectTo ?? new Map());
  const client = new HttpClient({
    signal: controller.signal,
    log: requests,
    connectTo,
    ...(options.ca ? { ca: options.ca } : {}),
  });
  const queue = new Queue(CONCURRENCY, controller.signal);
  const skippedResources: Skipped[] = [];
  const partialReasons = new Set<string>();

  try {
    options.onStart?.();

    // 1. The page, following up to 5 redirects within the user's registrable domain.
    let page: HttpResponse;
    let blockedAt: URL | null;
    try {
      ({ response: page, blockedAt } = await queue.run(() =>
        client.follow(requested, (next) => sameRegistrableDomain(requested, next)),
      ));
    } catch (err) {
      const message =
        err instanceof HttpError
          ? `Could not reach ${requested.href}: ${err.message}`
          : `Could not reach ${requested.href}`;
      return errorScan(requested.href, startedAt, started, requests, "unreachable", message);
    }
    if (blockedAt) {
      return errorScan(
        requested.href,
        startedAt,
        started,
        requests,
        "offsite-redirect",
        `Redirects to ${blockedAt.host}, which is outside ${registrableDomain(requested)}; scan a page that does not require sign-in.`,
        blockedAt.href,
      );
    }

    const finalUrl = new URL(page.url);
    const origin = finalUrl.origin;
    const local = isLocal(finalUrl);

    // 2. Plain-HTTP counterpart, in parallel with asset discovery (FR-006).
    const httpCheckPromise = runHttpCheck(client, queue, finalUrl, local);

    // 3. Scripts, imports and maps from the HTML.
    const isHtml = isHtmlResponse(
      typeof page.headers["content-type"] === "string" ? page.headers["content-type"] : undefined,
      page.body,
    );
    const js: JsSource[] = [];
    const scriptResponses: HttpResponse[] = [];
    const maps: SourceMapRef[] = [];
    let metaCsp: string | null = null;

    if (isHtml) {
      const html = page.body.toString("utf8");
      const extract = extractHtml(html, finalUrl);
      metaCsp = extract.metaCsp;
      for (const s of extract.inlineScripts) {
        js.push({
          url: finalUrl.href,
          text: s.text,
          startLine: s.startLine,
          originalSource: null,
          kind: "inline",
        });
      }
      await discoverAssets(
        extract.scriptUrls,
        extract.inlineScripts.map((s) => s.text),
        finalUrl,
        {
          client,
          queue,
          origin,
          js,
          scriptResponses,
          maps,
          skippedResources,
          partialReasons,
          signal: controller.signal,
        },
      );
    }

    const httpCheck = await httpCheckPromise;
    if (controller.signal.aborted) partialReasons.add("time budget reached");

    const ctx: ScanContext = {
      requestedUrl: requested,
      finalUrl,
      origin,
      local,
      page,
      isHtml,
      metaCsp,
      js,
      scriptResponses,
      maps,
      httpCheck,
    };

    const findings: Finding[] = [];
    const checks: CheckResult[] = CHECK_ORDER.map((id) => {
      const check = CHECKS[id];
      if (!check) return { id, status: "skipped", reason: "not implemented", measured: null };
      const outcome = check(ctx);
      const own = outcome.findings ?? [];
      findings.push(...own);
      return {
        id,
        status: own.length > 0 ? "failed" : outcome.status === "failed" ? "passed" : outcome.status,
        reason: outcome.reason ?? null,
        measured: outcome.measured ?? null,
      };
    });

    const sorted = sortFindings(findings);
    return {
      requestedUrl: requested.href,
      finalUrl: finalUrl.href,
      origin,
      local,
      startedAt,
      durationMs: Math.round(performance.now() - started),
      partial: partialReasons.size > 0,
      partialReasons: [...partialReasons],
      score: computeScore(sorted),
      findings: sorted,
      checks,
      requests,
      skippedResources,
      error: null,
    };
  } finally {
    clearTimeout(budgetTimer);
    client.close();
  }
}

async function runHttpCheck(
  client: HttpClient,
  queue: Queue,
  finalUrl: URL,
  local: boolean,
): Promise<HttpCheckResult> {
  if (local) return { kind: "skipped", reason: "local target" };
  if (finalUrl.protocol !== "https:") return { kind: "skipped", reason: "not HTTPS" };
  if (!isDefaultPort(finalUrl)) return { kind: "skipped", reason: "non-default port" };
  const httpUrl = new URL(finalUrl.href);
  httpUrl.protocol = "http:";
  try {
    const r = await queue.run(() =>
      client.request(httpUrl, { purpose: "http-check", timeoutMs: 5_000, maxBytes: 65_536 }),
    );
    const loc = r.headers.location;
    return { kind: "response", status: r.status, location: typeof loc === "string" ? loc : null };
  } catch (err) {
    if (err instanceof HttpError && err.kind === "aborted") {
      return { kind: "skipped", reason: "time budget" };
    }
    return { kind: "no-answer" };
  }
}

interface DiscoverDeps {
  client: HttpClient;
  queue: Queue;
  origin: string;
  js: JsSource[];
  scriptResponses: HttpResponse[];
  maps: SourceMapRef[];
  skippedResources: Skipped[];
  partialReasons: Set<string>;
  signal: AbortSignal;
}

async function discoverAssets(
  scriptUrls: URL[],
  inlineScripts: string[],
  pageUrl: URL,
  d: DiscoverDeps,
): Promise<void> {
  const fetched = new Set<string>();
  let scriptCount = 0;
  let mapCount = 0;

  const take = (url: URL): boolean => {
    if (url.origin !== d.origin) {
      d.skippedResources.push({ url: url.href, reason: "other origin" });
      return false;
    }
    if (fetched.has(url.href)) return false;
    if (scriptCount >= MAX_SCRIPTS) {
      d.skippedResources.push({ url: url.href, reason: `limit of ${MAX_SCRIPTS} scripts` });
      d.partialReasons.add(`limit of ${MAX_SCRIPTS} scripts reached`);
      return false;
    }
    fetched.add(url.href);
    scriptCount++;
    return true;
  };

  const fetchScript = async (url: URL, purpose: "script" | "import") => {
    try {
      const r = await d.queue.run(() => d.client.request(url, { purpose }));
      d.scriptResponses.push(r);
      if (r.truncated) d.partialReasons.add("a file was larger than 10,000,000 bytes");
      if (!isOk(r)) return null;
      const text = r.body.toString("utf8");
      d.js.push({ url: url.href, text, startLine: 1, originalSource: null, kind: purpose });
      return { url, text, headers: r.headers };
    } catch (err) {
      noteFailure(d, url, err);
      return null;
    }
  };

  // Level 0: scripts listed in the HTML.
  const level0 = scriptUrls.filter(take);
  const scripts = (await Promise.all(level0.map((u) => fetchScript(u, "script")))).filter(
    (s): s is NonNullable<typeof s> => s !== null,
  );

  // Level 1: same-origin imports those scripts name (research R4, one level only).
  const importUrls: URL[] = [];
  for (const text of inlineScripts) {
    for (const u of await findImports(text, pageUrl, d.origin)) importUrls.push(u);
  }
  for (const s of scripts) {
    for (const u of await findImports(s.text, s.url, d.origin)) importUrls.push(u);
  }
  const level1 = importUrls.filter(take);
  const imported = (await Promise.all(level1.map((u) => fetchScript(u, "import")))).filter(
    (s): s is NonNullable<typeof s> => s !== null,
  );

  // Source maps referenced by any fetched script (research R9).
  const mapJobs: Promise<void>[] = [];
  const mapSeen = new Set<string>();
  for (const s of [...scripts, ...imported]) {
    const ref = findMapReference(s.text, s.url, s.headers);
    if (ref.kind === "none") continue;
    if (ref.kind === "inline") {
      const sources = parseSourceMap(ref.json);
      if (sources) addMap(d, s.url.href, s.url.href, true, sources);
      continue;
    }
    const mapUrl = ref.url;
    if (mapUrl.origin !== d.origin) {
      d.skippedResources.push({ url: mapUrl.href, reason: "other origin" });
      continue;
    }
    if (mapSeen.has(mapUrl.href)) continue;
    if (mapCount >= MAX_MAPS) {
      d.skippedResources.push({ url: mapUrl.href, reason: `limit of ${MAX_MAPS} source maps` });
      d.partialReasons.add(`limit of ${MAX_MAPS} source maps reached`);
      continue;
    }
    mapSeen.add(mapUrl.href);
    mapCount++;
    mapJobs.push(
      (async () => {
        try {
          const r = await d.queue.run(() => d.client.request(mapUrl, { purpose: "source-map" }));
          if (!isOk(r)) return;
          const sources = parseSourceMap(r.body.toString("utf8"));
          if (sources) addMap(d, s.url.href, mapUrl.href, false, sources);
        } catch (err) {
          noteFailure(d, mapUrl, err);
        }
      })(),
    );
  }
  await Promise.all(mapJobs);
}

/** A script or map that could not be read leaves a gap, so the scan is partial. */
function noteFailure(d: DiscoverDeps, url: URL, err: unknown): void {
  if (!(err instanceof HttpError)) return;
  if (err.kind === "aborted") {
    d.skippedResources.push({ url: url.href, reason: "time budget" });
  } else if (err.kind === "timeout") {
    d.skippedResources.push({ url: url.href, reason: "timed out" });
    d.partialReasons.add("some requests timed out");
  }
}

function addMap(
  d: DiscoverDeps,
  scriptUrl: string,
  mapUrl: string,
  inline: boolean,
  sources: { source: string; content: string }[],
): void {
  d.maps.push({ scriptUrl, mapUrl, inline });
  for (const s of sources) {
    d.js.push({
      url: mapUrl,
      text: s.content,
      startLine: 1,
      originalSource: s.source,
      kind: "map-source",
    });
  }
}
