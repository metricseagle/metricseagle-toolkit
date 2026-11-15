// The only module that touches the network (research R2, FR-005 to FR-009).
import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import zlib from "node:zlib";
import { performance } from "node:perf_hooks";
import type { FetchedResource, HttpResponse, Purpose, TlsInfo } from "./types.js";
import { VERSION } from "../version.js";

export const USER_AGENT = `metricseagle-scan/${VERSION} (+https://metricseagle.com)`;
export const MAX_BYTES = 10_000_000;
const MAX_DECOMPRESSED = 50_000_000;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export class HttpError extends Error {
  constructor(
    readonly kind: "timeout" | "aborted" | "network",
    message: string,
  ) {
    super(message);
  }
}

/** `host:port` → `addr:port`, from METRICSEAGLE_SCAN_CONNECT_TO (contracts/cli.md). */
export type ConnectTo = Map<string, { host: string; port: number }>;

export function parseConnectTo(value: string | undefined): ConnectTo {
  const map: ConnectTo = new Map();
  if (!value) return map;
  for (const entry of value.split(",")) {
    const m = /^([^:]+):(\d+):(.+):(\d+)$/.exec(entry.trim());
    if (!m) continue;
    const [, host = "", port = "", addr = "", toPort = ""] = m;
    map.set(`${host.toLowerCase()}:${port}`, {
      host: addr.replace(/^\[|\]$/g, ""),
      port: Number(toPort),
    });
  }
  return map;
}

export interface ClientOptions {
  signal: AbortSignal;
  log: FetchedResource[];
  connectTo?: ConnectTo;
  /** Extra trusted CA certificates (PEM). NODE_EXTRA_CA_CERTS works as usual on top. */
  ca?: string[];
}

export interface RequestOptions {
  method?: "GET" | "HEAD";
  purpose: Purpose;
  maxBytes?: number;
  timeoutMs?: number;
}

function defaultPort(url: URL): number {
  return url.protocol === "https:" ? 443 : 80;
}

function isIpLiteral(host: string): boolean {
  return /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(":");
}

function decompress(body: Buffer, encoding: string | undefined, truncated: boolean): Buffer {
  const enc = (encoding ?? "").trim().toLowerCase();
  if (!enc || enc === "identity" || body.length === 0) return body;
  const opts = { maxOutputLength: MAX_DECOMPRESSED };
  const partial = truncated ? { finishFlush: zlib.constants.Z_SYNC_FLUSH } : {};
  try {
    if (enc === "gzip" || enc === "x-gzip") return zlib.gunzipSync(body, { ...opts, ...partial });
    if (enc === "deflate") {
      try {
        return zlib.inflateSync(body, { ...opts, ...partial });
      } catch {
        return zlib.inflateRawSync(body, { ...opts, ...partial });
      }
    }
    if (enc === "br") {
      const brPartial = truncated ? { finishFlush: zlib.constants.BROTLI_OPERATION_FLUSH } : {};
      return zlib.brotliDecompressSync(body, { ...opts, ...brPartial });
    }
  } catch {
    return Buffer.alloc(0);
  }
  return body;
}

function tlsInfo(socket: unknown): TlsInfo | null {
  if (!(socket instanceof tls.TLSSocket)) return null;
  const cert = socket.getPeerCertificate();
  const err = socket.authorizationError as unknown;
  let authorizationError: string | null = null;
  if (err) {
    const code = (err as { code?: unknown }).code;
    authorizationError = typeof code === "string" ? code : String((err as Error).message ?? err);
  }
  return {
    authorized: socket.authorized,
    authorizationError,
    protocol: socket.getProtocol() ?? null,
    validFrom: cert && "valid_from" in cert ? cert.valid_from : null,
    validTo: cert && "valid_to" in cert ? cert.valid_to : null,
  };
}

export class HttpClient {
  private readonly httpAgent = new http.Agent({ keepAlive: true, maxSockets: 4 });
  private readonly httpsAgent: https.Agent;

  constructor(private readonly opts: ClientOptions) {
    this.httpsAgent = new https.Agent({
      keepAlive: true,
      maxSockets: 4,
      // Record bad certificates instead of failing (spec US3 sc. 6) and still connect to
      // servers stuck below TLS 1.2 so the protocol check can report them (research R2).
      rejectUnauthorized: false,
      minVersion: "TLSv1",
      ciphers: "DEFAULT@SECLEVEL=0",
      ...(opts.ca?.length ? { ca: [...tls.rootCertificates, ...opts.ca] } : {}),
    });
  }

  close(): void {
    this.httpAgent.destroy();
    this.httpsAgent.destroy();
  }

  /** One request, no redirects. Every attempt, failed or not, is appended to the log. */
  request(url: URL, options: RequestOptions): Promise<HttpResponse> {
    const method = options.method ?? "GET";
    const maxBytes = options.maxBytes ?? MAX_BYTES;
    const entry: FetchedResource = {
      url: url.href,
      method,
      purpose: options.purpose,
      status: null,
      wireBytes: 0,
      ttfbMs: null,
      truncated: false,
      error: null,
    };
    this.opts.log.push(entry);

    if (this.opts.signal.aborted) {
      entry.error = "time budget";
      return Promise.reject(new HttpError("aborted", "time budget"));
    }

    const timeout = AbortSignal.timeout(options.timeoutMs ?? 10_000);
    const signal = AbortSignal.any([this.opts.signal, timeout]);
    const isHttps = url.protocol === "https:";
    const port = url.port ? Number(url.port) : defaultPort(url);
    const target = this.opts.connectTo?.get(`${url.hostname.toLowerCase()}:${port}`);
    const hostname = url.hostname.replace(/^\[|\]$/g, "");

    const reqOptions: https.RequestOptions = {
      method,
      host: target?.host ?? hostname,
      port: target?.port ?? port,
      path: `${url.pathname}${url.search}`,
      agent: isHttps ? this.httpsAgent : this.httpAgent,
      headers: {
        Host: url.host,
        "User-Agent": USER_AGENT,
        Accept: "*/*",
        "Accept-Encoding": "gzip, deflate, br",
      },
      signal,
      ...(isHttps && !isIpLiteral(hostname) ? { servername: hostname } : {}),
    };

    const started = performance.now();
    return new Promise<HttpResponse>((resolve, reject) => {
      const fail = (err: unknown) => {
        const kind = timeout.aborted ? "timeout" : this.opts.signal.aborted ? "aborted" : "network";
        const message =
          kind === "timeout"
            ? "timed out"
            : kind === "aborted"
              ? "time budget"
              : ((err as NodeJS.ErrnoException)?.code ?? (err as Error)?.message ?? "error");
        entry.error = message;
        reject(new HttpError(kind, message));
      };

      const req = (isHttps ? https : http).request(reqOptions, (res) => {
        const ttfbMs = Math.round(performance.now() - started);
        entry.status = res.statusCode ?? null;
        entry.ttfbMs = ttfbMs;
        const tlsDetails = tlsInfo(res.socket);
        const chunks: Buffer[] = [];
        let wire = 0;
        let truncated = false;
        res.on("data", (chunk: Buffer) => {
          if (truncated) return;
          const room = maxBytes - wire;
          if (chunk.length > room) {
            chunks.push(chunk.subarray(0, room));
            wire += room;
            truncated = true;
            res.destroy();
            finish();
            return;
          }
          chunks.push(chunk);
          wire += chunk.length;
        });
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          entry.wireBytes = wire;
          entry.truncated = truncated;
          const raw = Buffer.concat(chunks);
          const encoding = res.headers["content-encoding"];
          resolve({
            url: url.href,
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: method === "HEAD" ? Buffer.alloc(0) : decompress(raw, encoding, truncated),
            wireBytes: wire,
            ttfbMs,
            truncated,
            tls: tlsDetails,
          });
        };
        res.on("end", finish);
        res.on("error", (err) => {
          if (!done) {
            entry.wireBytes = wire;
            fail(err);
            done = true;
          }
        });
      });
      req.on("error", fail);
      req.end();
    });
  }

  /**
   * Follow up to `maxRedirects` redirects. `allow` decides, before each hop is requested,
   * whether the next URL may be fetched; when it returns false the chain stops there.
   */
  async follow(
    start: URL,
    allow: (next: URL) => boolean,
    maxRedirects = 5,
  ): Promise<{ response: HttpResponse; blockedAt: URL | null }> {
    let url = start;
    for (let hop = 0; ; hop++) {
      const response = await this.request(url, { purpose: hop === 0 ? "page" : "redirect" });
      const location = response.headers.location;
      const isRedirect = REDIRECT_STATUSES.has(response.status) && typeof location === "string";
      if (!isRedirect || hop >= maxRedirects) {
        // The response that ends the chain is the page; earlier hops are redirects.
        this.relabelLast(url.href, "page");
        return { response, blockedAt: null };
      }
      this.relabelLast(url.href, "redirect");
      const next = new URL(location, url);
      if (!allow(next)) return { response, blockedAt: next };
      url = next;
    }
  }

  private relabelLast(href: string, purpose: Purpose): void {
    for (let i = this.opts.log.length - 1; i >= 0; i--) {
      const e = this.opts.log[i];
      if (e && e.url === href && (e.purpose === "page" || e.purpose === "redirect")) {
        e.purpose = purpose;
        return;
      }
    }
  }
}
