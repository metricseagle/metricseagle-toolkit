// T017
import { describe, expect, it } from "vitest";
import { isLocal, normaliseUrl, sameRegistrableDomain } from "../../src/scan/target.js";
import { ScanFailure } from "../../src/scan/types.js";

describe("normaliseUrl (FR-002)", () => {
  it("adds https:// when the scheme is missing", () => {
    expect(normaliseUrl("example.com").href).toBe("https://example.com/");
    expect(normaliseUrl("example.com:8443/x").href).toBe("https://example.com:8443/x");
  });
  it("keeps http and https", () => {
    expect(normaliseUrl("http://example.com/a").href).toBe("http://example.com/a");
  });
  it("rejects other schemes with invalid-url", () => {
    expect(() => normaliseUrl("ftp://x")).toThrow(ScanFailure);
    try {
      normaliseUrl("ftp://x");
    } catch (e) {
      expect((e as ScanFailure).code).toBe("invalid-url");
    }
    expect(() => normaliseUrl("")).toThrow(ScanFailure);
  });
});

describe("isLocal (research R7)", () => {
  it.each([
    "http://localhost:3000/",
    "http://app.localhost/",
    "http://printer.local/",
    "http://127.0.0.1/",
    "http://10.1.2.3/",
    "http://192.168.0.1/",
    "http://172.16.0.1/",
    "http://169.254.1.1/",
    "http://100.64.0.1/",
    "http://[::1]/",
    "http://[fd00::1]/",
    "http://[fe80::1]/",
  ])("%s is local", (u) => expect(isLocal(new URL(u))).toBe(true));

  it.each([
    "https://example.com/",
    "http://8.8.8.8/",
    "http://172.32.0.1/",
    "http://[2001:db8::1]/",
  ])("%s is not local", (u) => expect(isLocal(new URL(u))).toBe(false));
});

describe("sameRegistrableDomain (research R5)", () => {
  const same = (a: string, b: string) => sameRegistrableDomain(new URL(a), new URL(b));
  it("treats www and apex as the same site", () => {
    expect(same("https://www.example.co.uk/", "https://example.co.uk/")).toBe(true);
    expect(same("https://app.example.com/", "https://example.com/")).toBe(true);
  });
  it("separates sites on public suffixes", () => {
    expect(same("https://a.github.io/", "https://b.github.io/")).toBe(false);
    expect(same("https://example.com/", "https://login.provider.com/")).toBe(false);
  });
});
