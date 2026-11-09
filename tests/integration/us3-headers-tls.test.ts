// T037: spec US3 scenarios 1-8.
import { describe, expect, it } from "vitest";
import { scan } from "../../src/scan/scanner.js";
import { startSite } from "../fixtures/server.js";
import { bare, clean, httpClosed } from "../fixtures/sites/index.js";
import { check, rules, scanSite, site } from "./helpers.js";

describe("US3: headers, HTTPS and TLS", () => {
  it("a clean site passes every check with score 100", async () => {
    const r = await scanSite(await site(clean));
    expect(r.findings).toEqual([]);
    expect(r.score).toBe(100);
    expect(check(r, "tls-protocol").measured).toEqual({ protocol: "TLSv1.3" });
    expect(check(r, "https-redirect").status).toBe("passed");
  });

  it("a bare site gets the header findings and a high https-redirect finding", async () => {
    const r = await scanSite(await site(bare));
    expect(rules(r).sort()).toEqual(
      [
        "csp-missing:medium",
        "framing-missing:medium",
        "hsts-missing:medium",
        "http-no-redirect:high",
        "nosniff-missing:low",
        "referrer-missing:low",
      ].sort(),
    );
  });

  it.each([
    ["/unsafe-inline", "csp-unsafe-inline:low"],
    ["/nonce", null],
    ["/wildcard", "csp-wildcard:low"],
    ["/no-script-policy", "csp-no-script-policy:low"],
    ["/meta-csp", null],
    ["/report-only", "csp-missing:medium"],
  ])("CSP variant %s", async (path, expected) => {
    const r = await scanSite(await site(bare), path);
    expect(rules(r, "header-csp")).toEqual(expected ? [expected] : []);
  });

  it("meta CSP never counts for framing; report-only CSP neither", async () => {
    const s = await site(bare);
    expect(rules(await scanSite(s, "/meta-csp"), "header-framing")).toEqual([
      "framing-missing:medium",
    ]);
    expect(rules(await scanSite(s, "/xfo-deny"), "header-framing")).toEqual([]);
    expect(rules(await scanSite(s, "/xfo-allowall"), "header-framing")).toEqual([
      "framing-missing:medium",
    ]);
    expect(rules(await scanSite(s, "/hsts-short"), "header-hsts")).toEqual(["hsts-short:medium"]);
    expect(rules(await scanSite(s, "/unsafe-url"), "header-referrer-policy")).toEqual([
      "referrer-unsafe-url:low",
    ]);
  });

  it("passes the redirect check when nothing answers on plain HTTP", async () => {
    const r = await scanSite(await site(httpClosed));
    expect(check(r, "https-redirect").status).toBe("passed");
  });

  it.each([
    ["expired", "cert-expired"],
    ["not-yet-valid", "cert-not-yet-valid"],
    ["wrong-host", "cert-hostname-mismatch"],
    ["self-signed", "cert-self-signed"],
  ] as const)(
    "a %s certificate is critical and the report is still complete",
    async (leaf, rule) => {
      const r = await scanSite(await site(clean, leaf));
      expect(rules(r, "tls-certificate")).toEqual([`${rule}:critical`]);
      expect(r.checks.filter((c) => c.status !== "skipped")).toHaveLength(r.checks.length);
      expect(check(r, "header-csp").status).toBe("passed");
      expect(r.score).toBeLessThanOrEqual(40);
    },
  );

  it("expiry within 14 days is high, within 30 days low", async () => {
    expect(
      rules(await scanSite(await site(clean, "expires-in-10-days")), "tls-certificate"),
    ).toEqual(["cert-expiring:high"]);
    expect(
      rules(await scanSite(await site(clean, "expires-in-20-days")), "tls-certificate"),
    ).toEqual(["cert-expiring:low"]);
    const ok = await scanSite(await site(clean));
    expect(check(ok, "tls-certificate").measured!.daysToExpiry).toBeGreaterThan(190);
  });

  it("skips HTTPS-only checks for local targets without lowering the score", async () => {
    const s = await startSite({ ...bare, http: "serve" });
    try {
      const r = await scan(`http://127.0.0.1:${s.httpPort}/`);
      for (const id of ["tls-certificate", "tls-protocol", "https-redirect", "header-hsts"]) {
        expect(check(r, id)).toMatchObject({ status: "skipped", reason: "local target" });
      }
      expect(
        rules(r).some(
          (x) => x.startsWith("hsts") || x.startsWith("http-") || x.startsWith("site-"),
        ),
      ).toBe(false);
    } finally {
      await s.close();
    }
  });

  it("skips the HTTP redirect check on a non-default HTTPS port", async () => {
    const s = await site(clean);
    const r = await scan(`https://${s.host}:8443/`, {
      connectTo: `${s.host}:8443:127.0.0.1:${s.httpsPort}`,
      ca: [(await import("../fixtures/certs.js").then((m) => m.testPki())).caCert],
    });
    expect(check(r, "https-redirect")).toMatchObject({
      status: "skipped",
      reason: "non-default port",
    });
  });

  it("follows an http:// input that redirects to HTTPS and scans the HTTPS page", async () => {
    const r = await scanSite(await site(clean), "/", { scheme: "http" });
    expect(r.finalUrl).toBe("https://shop.example.test/");
    expect(check(r, "https-redirect").status).toBe("passed");
  });

  it("reports plain HTTP when an http:// input does not end on HTTPS", async () => {
    const r = await scanSite(await site({ ...bare, https: false }), "/", { scheme: "http" });
    expect(rules(r, "https-redirect")).toEqual(["site-plain-http:high"]);
    expect(check(r, "header-hsts").reason).toBe("not HTTPS");
  });
});
