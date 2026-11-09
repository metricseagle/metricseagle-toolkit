import { getDomain } from "tldts";
import { ScanFailure } from "./types.js";

/** FR-002: add `https://` when no scheme is given; only http and https are accepted. */
export function normaliseUrl(input: string): URL {
  const trimmed = input.trim();
  if (trimmed === "") throw new ScanFailure("invalid-url", "No URL given.");
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^[^/]+:\d+(\/|$)/.test(trimmed);
  const candidate = hasScheme ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new ScanFailure("invalid-url", `Not a valid URL: ${input}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ScanFailure(
      "invalid-url",
      `Only http and https URLs can be scanned, not ${url.protocol}`,
    );
  }
  if (url.username || url.password) {
    throw new ScanFailure("invalid-url", "URLs with credentials are not scanned.");
  }
  url.hash = "";
  return url;
}

function ipv4Parts(host: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((p) => p <= 255) ? parts : null;
}

function isLocalIpv4(p: number[]): boolean {
  const [a = 0, b = 0] = p;
  return (
    a === 127 ||
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a === 0
  );
}

function isLocalIpv6(host: string): boolean {
  const h = host.toLowerCase();
  if (h === "::1" || h === "::") return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(h);
  if (mapped?.[1]) {
    const p = ipv4Parts(mapped[1]);
    return p ? isLocalIpv4(p) : false;
  }
  const first = parseInt(h.split(":")[0] || "0", 16);
  // fc00::/7 (unique local) and fe80::/10 (link-local)
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80;
}

/** Research R7: classify by the host name as written, never by the resolved address. */
export function isLocal(url: URL): boolean {
  let host = url.hostname.toLowerCase();
  if (host.startsWith("[") && host.endsWith("]")) return isLocalIpv6(host.slice(1, -1));
  if (host.endsWith(".")) host = host.slice(0, -1);
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return true;
  const v4 = ipv4Parts(host);
  return v4 ? isLocalIpv4(v4) : false;
}

/** Research R5: registrable domain (eTLD+1) from the bundled Public Suffix List. */
export function registrableDomain(url: URL): string {
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[") || ipv4Parts(host)) return host;
  return getDomain(host, { allowPrivateDomains: true }) ?? host;
}

export function sameRegistrableDomain(a: URL, b: URL): boolean {
  return registrableDomain(a) === registrableDomain(b);
}

/** Research R6: exact scheme, host and port. */
export function sameOrigin(url: URL, origin: string): boolean {
  return url.origin === origin;
}

export function isDefaultPort(url: URL): boolean {
  return url.port === "";
}
