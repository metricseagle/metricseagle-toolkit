import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { VERSION } from "../../src/version.js";
import { USER_AGENT } from "../../src/scan/http-client.js";

it("src/version.ts matches package.json", () => {
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  expect(VERSION).toBe(pkg.version);
});

it("the user agent carries no personal data (FR-009)", () => {
  expect(USER_AGENT).toBe(`metricseagle-scan/${VERSION} (+https://metricseagle.com)`);
});
