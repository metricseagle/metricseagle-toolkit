import type { HttpResponse, ScanContext } from "../../src/scan/types.js";

export function fakeResponse(over: Partial<HttpResponse> = {}): HttpResponse {
  return {
    url: "https://shop.example.test/",
    status: 200,
    headers: { "content-type": "text/html" },
    body: Buffer.from("<!doctype html>"),
    wireBytes: 1000,
    ttfbMs: 100,
    truncated: false,
    tls: {
      authorized: true,
      authorizationError: null,
      protocol: "TLSv1.3",
      validFrom: new Date(Date.now() - 86_400_000).toUTCString(),
      validTo: new Date(Date.now() + 100 * 86_400_000).toUTCString(),
    },
    ...over,
  };
}

export function fakeContext(
  over: Partial<ScanContext> = {},
  headers: HttpResponse["headers"] = {},
): ScanContext {
  const finalUrl = over.finalUrl ?? new URL("https://shop.example.test/");
  return {
    requestedUrl: finalUrl,
    finalUrl,
    origin: finalUrl.origin,
    local: false,
    page: fakeResponse({ headers: { "content-type": "text/html", ...headers } }),
    isHtml: true,
    metaCsp: null,
    js: [],
    scriptResponses: [],
    maps: [],
    httpCheck: { kind: "response", status: 301, location: "https://shop.example.test/" },
    ...over,
  };
}
