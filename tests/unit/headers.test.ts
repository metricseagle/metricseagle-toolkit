// T036: research R10 header rules.
import { describe, expect, it } from "vitest";
import {
  cspCheck,
  framingCheck,
  hstsCheck,
  nosniffCheck,
  referrerPolicyCheck,
} from "../../src/scan/checks/headers.js";
import type { CheckOutcome } from "../../src/scan/types.js";
import { fakeContext } from "./helpers.js";

const verdict = (o: CheckOutcome) =>
  o.findings?.length ? `${o.findings[0]!.rule}:${o.findings[0]!.severity}` : o.status;

describe("Content-Security-Policy", () => {
  const csp = (value?: string, metaCsp: string | null = null) =>
    verdict(cspCheck(fakeContext({ metaCsp }, value ? { "content-security-policy": value } : {})));

  it("missing is medium", () => expect(csp()).toBe("csp-missing:medium"));
  it("strict policy passes", () => expect(csp("default-src 'self'")).toBe("passed"));
  it("'unsafe-inline' without nonce or hash is low", () =>
    expect(csp("script-src 'self' 'unsafe-inline'")).toBe("csp-unsafe-inline:low"));
  it("'unsafe-inline' with a nonce passes", () =>
    expect(csp("script-src 'self' 'unsafe-inline' 'nonce-abc'")).toBe("passed"));
  it("'unsafe-inline' with a hash passes", () =>
    expect(csp("script-src 'unsafe-inline' 'sha256-abc='")).toBe("passed"));
  it("script-src * is low", () => expect(csp("script-src *")).toBe("csp-wildcard:low"));
  it("default-src applies when there is no script-src", () =>
    expect(csp("default-src * ; img-src 'self'")).toBe("csp-wildcard:low"));
  it("a policy without script or default source is low", () =>
    expect(csp("frame-ancestors 'none'")).toBe("csp-no-script-policy:low"));
  it("a <meta> CSP counts for presence", () =>
    expect(csp(undefined, "default-src 'self'")).toBe("passed"));
  it("Report-Only does not count", () =>
    expect(
      verdict(
        cspCheck(fakeContext({}, { "content-security-policy-report-only": "default-src 'self'" })),
      ),
    ).toBe("csp-missing:medium"));
});

describe("Strict-Transport-Security", () => {
  const hsts = (value?: string) =>
    verdict(hstsCheck(fakeContext({}, value ? { "strict-transport-security": value } : {})));
  it("missing is medium", () => expect(hsts()).toBe("hsts-missing:medium"));
  it("below 6 months is medium", () => expect(hsts("max-age=600")).toBe("hsts-short:medium"));
  it("15768000 passes", () => expect(hsts("max-age=15768000")).toBe("passed"));
  it("is skipped on plain HTTP and for local targets", () => {
    expect(hstsCheck(fakeContext({ finalUrl: new URL("http://shop.example.test/") })).status).toBe(
      "skipped",
    );
    expect(hstsCheck(fakeContext({ local: true })).reason).toBe("local target");
  });
});

describe("framing", () => {
  const framing = (headers: Record<string, string>, metaCsp: string | null = null) =>
    verdict(framingCheck(fakeContext({ metaCsp }, headers)));
  it("nothing is medium", () => expect(framing({})).toBe("framing-missing:medium"));
  it("frame-ancestors in the CSP header passes", () =>
    expect(framing({ "content-security-policy": "frame-ancestors 'none'" })).toBe("passed"));
  it("X-Frame-Options DENY and SAMEORIGIN pass", () => {
    expect(framing({ "x-frame-options": "DENY" })).toBe("passed");
    expect(framing({ "x-frame-options": "sameorigin" })).toBe("passed");
  });
  it("X-Frame-Options ALLOWALL is medium", () =>
    expect(framing({ "x-frame-options": "ALLOWALL" })).toBe("framing-missing:medium"));
  it("a <meta> CSP never counts for framing", () =>
    expect(framing({}, "frame-ancestors 'none'")).toBe("framing-missing:medium"));
});

describe("nosniff and Referrer-Policy", () => {
  it("nosniff missing is low", () => {
    expect(verdict(nosniffCheck(fakeContext()))).toBe("nosniff-missing:low");
    expect(verdict(nosniffCheck(fakeContext({}, { "x-content-type-options": "nosniff" })))).toBe(
      "passed",
    );
  });
  it("Referrer-Policy missing or unsafe-url is low", () => {
    expect(verdict(referrerPolicyCheck(fakeContext()))).toBe("referrer-missing:low");
    expect(verdict(referrerPolicyCheck(fakeContext({}, { "referrer-policy": "unsafe-url" })))).toBe(
      "referrer-unsafe-url:low",
    );
    expect(
      verdict(referrerPolicyCheck(fakeContext({}, { "referrer-policy": "no-referrer" }))),
    ).toBe("passed");
  });
});
