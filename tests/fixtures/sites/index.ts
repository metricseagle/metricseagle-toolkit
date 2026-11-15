// Fixture sites from quickstart.md, "Fixture sites". Each is a SiteDef for tests/fixtures/server.ts.
import { FAKE, PLACEHOLDERS, rand } from "../fake.js";
import { GOOD_HEADERS, HTML, JS, type Route, type SiteDef } from "../server.js";

const page = (body: string, headers: Record<string, string> = GOOD_HEADERS): Route => ({
  headers: { ...HTML, ...headers },
  body: `<!doctype html>\n<html><head><title>Fixture</title></head><body>\n${body}\n</body></html>\n`,
});
const js = (body: string, headers: Record<string, string> = {}): Route => ({
  headers: { ...JS, ...headers },
  body,
});

/** US1: one fake key per rule, spread over an external bundle, an inline script and an import. */
export const leaky: SiteDef = {
  routes: {
    "/": page(
      [
        `<script>window.__cfg={openai:"${FAKE.openai}"};</script>`,
        `<script type="module" src="/assets/app.js"></script>`,
        `<script src="/assets/vendor.js"></script>`,
        `<script src="https://cdn.other.test/widget.js"></script>`,
      ].join("\n"),
    ),
    "/assets/app.js": js(
      [
        `import { aws } from "./aws.js";`,
        `const stripe="${FAKE.stripeLive}";const ant="${FAKE.anthropic}";`,
        `const sb="${FAKE.sbSecret}",svc="${FAKE.supabaseServiceJwt}",url="${FAKE.supabaseUrl}";`,
        `const t="${FAKE.stripeTest}",pk="${FAKE.stripePublishable}",legacy="${FAKE.openaiLegacy}";`,
        `const rk="${FAKE.stripeRestricted}";export default {stripe,ant,sb,svc,url,t,pk,legacy,rk,aws};`,
      ].join("\n"),
    ),
    "/assets/vendor.js": js(
      `!function(){var a="${FAKE.stripeLive}",b="${FAKE.awsIdAlone}";console.log(a,b)}();`,
    ),
    "/assets/aws.js": js(
      `export const aws={accessKeyId:"${FAKE.awsIdPaired}",secretAccessKey:"${FAKE.awsSecret}"};`,
    ),
  },
};

/** US1: placeholder values that must never be reported. */
export const placeholders: SiteDef = {
  routes: {
    "/": page(`<script src="/app.js"></script>`),
    "/app.js": js(
      Object.values(PLACEHOLDERS)
        .map((v, i) => `const p${i}="${v}";`)
        .join("\n") + `\nconst pk="${FAKE.stripePublishable}";`,
    ),
  },
};

/** FR-013: Supabase URL + anon key, and the sb_publishable_ variant on /new. */
export const supabaseAnon: SiteDef = {
  routes: {
    "/": page(
      `<script>const s=createClient("${FAKE.supabaseUrl}","${FAKE.supabaseAnonJwt}")</script>`,
    ),
    "/new": page(
      `<script>const s=createClient("${FAKE.supabaseUrl}","${FAKE.sbPublishable}")</script>`,
    ),
  },
};

/** US2/US3: everything right. */
export const clean: SiteDef = {
  routes: {
    "/": page(`<script src="/app.js"></script><p>Hello</p>`),
    "/app.js": js(`console.log("hello")`),
  },
  http: "redirect",
};

const bareRoutes: Record<string, Route> = {
  "/": page(`<p>bare</p>`, {}),
  "/unsafe-inline": page(`<p>x</p>`, {
    ...GOOD_HEADERS,
    "content-security-policy": "script-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
  }),
  "/nonce": page(`<p>x</p>`, {
    ...GOOD_HEADERS,
    "content-security-policy":
      "script-src 'self' 'unsafe-inline' 'nonce-abc123'; frame-ancestors 'none'",
  }),
  "/wildcard": page(`<p>x</p>`, {
    ...GOOD_HEADERS,
    "content-security-policy": "script-src *; frame-ancestors 'none'",
  }),
  "/no-script-policy": page(`<p>x</p>`, {
    ...GOOD_HEADERS,
    "content-security-policy": "frame-ancestors 'none'",
  }),
  "/hsts-short": page(`<p>x</p>`, { ...GOOD_HEADERS, "strict-transport-security": "max-age=600" }),
  "/xfo-allowall": page(`<p>x</p>`, {
    ...GOOD_HEADERS,
    "content-security-policy": "default-src 'self'",
    "x-frame-options": "ALLOWALL",
  }),
  "/xfo-deny": page(`<p>x</p>`, {
    ...GOOD_HEADERS,
    "content-security-policy": "default-src 'self'",
    "x-frame-options": "DENY",
  }),
  "/unsafe-url": page(`<p>x</p>`, { ...GOOD_HEADERS, "referrer-policy": "unsafe-url" }),
  "/meta-csp": page(
    `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; frame-ancestors 'none'">`,
    {
      "strict-transport-security": GOOD_HEADERS["strict-transport-security"]!,
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  ),
  "/report-only": page(`<p>x</p>`, {
    "content-security-policy-report-only": "default-src 'self'; frame-ancestors 'none'",
    "strict-transport-security": GOOD_HEADERS["strict-transport-security"]!,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  }),
};

/** US3: no security headers, and plain HTTP serves content. */
export const bare: SiteDef = { routes: bareRoutes, http: "serve" };

/** US3 sc. 5: HTTP port closed (nothing answers) passes the redirect check. */
export const httpClosed: SiteDef = { routes: { "/": page(`<p>x</p>`) }, http: "none" };

/** US4: source maps, referenced in every supported way and not referenced at all. */
const mapJson = (source: string, content: string) =>
  JSON.stringify({
    version: 3,
    file: "x.js",
    mappings: "AAAA",
    sources: [source],
    sourcesContent: [content],
  });
export const maps: SiteDef = {
  routes: {
    "/": page(
      ["a", "b", "c", "d", "e", "f"].map((n) => `<script src="/${n}.js"></script>`).join("\n"),
    ),
    "/a.js": js(`console.log("a");\n//# sourceMappingURL=a.js.map`),
    "/a.js.map": {
      headers: { "content-type": "application/json" },
      body: mapJson("src/pay.ts", `export const key = "${FAKE.stripeLive}";\n`),
    },
    "/b.js": js(`console.log("b");`, { SourceMap: "b.js.map" }),
    "/b.js.map": {
      headers: { "content-type": "application/json" },
      body: mapJson("src/b.ts", "export const b = 1;"),
    },
    "/c.js": js(`console.log("c");\n//# sourceMappingURL=c.js.map`),
    "/d.js": js(`console.log("d");\n//# sourceMappingURL=d.js.map`),
    "/d.js.map": page("<p>not a map</p>"),
    "/e.js": js(
      `console.log("e");\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(mapJson("src/e.ts", "export const e = 1;")).toString("base64")}`,
    ),
    "/f.js": js(`console.log("f");`),
    "/f.js.map": {
      headers: { "content-type": "application/json" },
      body: mapJson("src/f.ts", "x"),
    },
  },
};

/** US4: 11 referenced maps, only 10 may be fetched. */
export const manyMaps: SiteDef = {
  routes: Object.fromEntries([
    ["/", page(Array.from({ length: 11 }, (_, i) => `<script src="/m${i}.js"></script>`).join(""))],
    ...Array.from({ length: 11 }, (_, i) => [
      `/m${i}.js`,
      js(`var m${i};\n//# sourceMappingURL=m${i}.js.map`),
    ]),
    ...Array.from({ length: 11 }, (_, i) => [
      `/m${i}.js.map`,
      { headers: { "content-type": "application/json" }, body: mapJson(`src/m${i}.ts`, "x") },
    ]),
  ]),
};

const bigScript = (bytes: number, seed: number) => `/* ${rand(bytes, seed)} */`;

/** US6: slow first byte and heavy same-origin JavaScript. */
export const slowHeavy: SiteDef = {
  routes: {
    "/": {
      ...page(`<script src="/big1.js"></script><script src="/big2.js"></script>`),
      delayMs: 2500,
    },
    "/big1.js": js(bigScript(1_750_000, 21)),
    "/big2.js": js(bigScript(1_750_000, 22)),
  },
};
export const slowishMedium: SiteDef = {
  routes: {
    "/": { ...page(`<script src="/big.js"></script>`), delayMs: 1000 },
    "/big.js": js(bigScript(1_500_000, 23)),
  },
};
export const gzipHeavy: SiteDef = {
  routes: {
    "/": page(`<script src="/big.js"></script>`),
    "/big.js": { ...js("a".repeat(2_000_000)), encoding: "gzip" },
  },
};
export function weightExactly(totalBytes: number): SiteDef {
  const html = page(`<script src="/w.js"></script>`);
  const htmlLen = Buffer.byteLength(html.body as string);
  return { routes: { "/": html, "/w.js": js("x".repeat(totalBytes - htmlLen)) } };
}

/** SC-003: 1 page, 20 scripts, 5 MB, 50 ms latency per request. */
export const typical: SiteDef = {
  latencyMs: 50,
  routes: Object.fromEntries([
    ["/", page(Array.from({ length: 20 }, (_, i) => `<script src="/t${i}.js"></script>`).join(""))],
    ...Array.from({ length: 20 }, (_, i) => [`/t${i}.js`, js(bigScript(245_000, 100 + i))]),
  ]),
};

/**
 * FR-031: 16 scripts that never finish. With 4 at a time and a 10 s timeout each, they need
 * 40 s, so the 28 s scan budget fires first.
 */
export const hang: SiteDef = {
  routes: {
    "/": page(Array.from({ length: 16 }, (_, i) => `<script src="/h${i}.js"></script>`).join("")),
    ...Object.fromEntries(
      Array.from({ length: 16 }, (_, i) => [`/h${i}.js`, { ...js("var x = 1;"), hang: true }]),
    ),
  },
};

/** Limits: 60 referenced scripts, only 50 may be fetched. */
export function manyScripts(latencyMs = 0): SiteDef {
  return {
    latencyMs,
    routes: Object.fromEntries([
      [
        "/",
        page(Array.from({ length: 60 }, (_, i) => `<script src="/s${i}.js"></script>`).join("")),
      ],
      ...Array.from({ length: 60 }, (_, i) => [`/s${i}.js`, js(`var s${i};`)]),
    ]),
  };
}

/** Edge case: the page redirects to another registrable domain. */
export const offsiteRedirect: SiteDef = {
  routes: {
    "/": { status: 302, headers: { location: "/start" } },
    "/start": { status: 302, headers: { location: "https://login.other-provider.test/authorize" } },
  },
};

/** Edge cases: redirect chain within the domain, error pages, non-HTML, cookies. */
export const edge: SiteDef = {
  routes: {
    "/": { status: 301, headers: { location: "/a" } },
    "/a": { status: 302, headers: { location: "/b" } },
    "/b": page(`<script src="/app.js"></script>`),
    "/app.js": js(`console.log(1)`),
    "/missing": { ...page(`<script src="/app.js"></script>`), status: 404 },
    "/error": { ...page(`<p>oops</p>`), status: 500 },
    "/api": {
      headers: { "content-type": "application/json", ...GOOD_HEADERS },
      body: `{"ok":true}`,
    },
    "/gz": { ...page(`<script src="/gz.js"></script>`), encoding: "gzip" },
    "/gz.js": { ...js(`const k="${FAKE.stripeLive}"`), encoding: "br" },
    "/cookie": {
      ...page(`<script src="/app.js"></script>`),
      headers: { ...HTML, ...GOOD_HEADERS, "set-cookie": "session=abc; Path=/" },
    },
    "/loop": { status: 302, headers: { location: "/loop" } },
  },
};
