// T020: research R8 rules, placeholder filter, masking, locations.
import { describe, expect, it } from "vitest";
import { analyzeSecrets, isPlaceholder, mask } from "../../src/scan/checks/secrets.js";
import type { JsSource } from "../../src/scan/types.js";
import { FAKE, PLACEHOLDERS, rand } from "../fixtures/fake.js";

const src = (text: string, url = "https://shop.example.test/app.js"): JsSource => ({
  url,
  text,
  startLine: 1,
  originalSource: null,
  kind: "script",
});

const rulesOf = (text: string) =>
  analyzeSecrets([src(text)]).findings.map((f) => [f.rule, f.severity]);

describe("secret rules", () => {
  it.each([
    ["openai project key", FAKE.openai, "openai-api-key", "critical"],
    ["openai legacy key", FAKE.openaiLegacy, "openai-api-key", "critical"],
    ["anthropic key", FAKE.anthropic, "anthropic-api-key", "critical"],
    ["stripe live secret", FAKE.stripeLive, "stripe-live-secret", "critical"],
    ["stripe live restricted", FAKE.stripeRestricted, "stripe-live-secret", "critical"],
    ["stripe test secret", FAKE.stripeTest, "stripe-test-secret", "high"],
    ["supabase sb_secret_", FAKE.sbSecret, "supabase-service-role", "critical"],
    ["supabase service_role JWT", FAKE.supabaseServiceJwt, "supabase-service-role", "critical"],
    ["lone AWS access key id", FAKE.awsIdAlone, "aws-access-key-id", "high"],
  ])("%s", (_name, value, rule, severity) => {
    expect(rulesOf(`const k = "${value}";`)).toEqual([[rule, severity]]);
  });

  it("does not report an Anthropic key as OpenAI", () => {
    expect(rulesOf(`"${FAKE.anthropic}"`).map(([r]) => r)).toEqual(["anthropic-api-key"]);
  });

  it("does not report publishable keys", () => {
    expect(
      rulesOf(`"${FAKE.stripePublishable}" "${FAKE.sbPublishable}" "${FAKE.supabaseAnonJwt}"`),
    ).toEqual([]);
  });

  it("upgrades an AWS id to critical when a secret follows a keyword in the same file", () => {
    const text = `x={accessKeyId:"${FAKE.awsIdPaired}",secretAccessKey:"${FAKE.awsSecret}"}`;
    expect(rulesOf(text)).toEqual([["aws-access-key-pair", "critical"]]);
    const before = `s={secretAccessKey:"${FAKE.awsSecret}"};y="${FAKE.awsIdPaired}"`;
    expect(rulesOf(before)).toEqual([["aws-access-key-pair", "critical"]]);
  });

  it("drops every placeholder", () => {
    for (const p of Object.values(PLACEHOLDERS)) expect(rulesOf(`"${p}"`)).toEqual([]);
    expect(isPlaceholder("x".repeat(10))).toBe(true);
    expect(isPlaceholder("0".repeat(12))).toBe(true);
    expect(isPlaceholder(rand(32, 99))).toBe(false);
  });

  it("deduplicates by value and merges locations", () => {
    const { findings } = analyzeSecrets([
      src(`a="${FAKE.stripeLive}"`, "https://shop.example.test/a.js"),
      src(`b="${FAKE.stripeLive}"`, "https://shop.example.test/b.js"),
      src(`b="${FAKE.stripeLive}"`, "https://shop.example.test/b.js"),
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]!.locations.map((l) => l.url)).toEqual([
      "https://shop.example.test/a.js",
      "https://shop.example.test/b.js",
    ]);
  });

  it("reports 1-based line and column, also in single-line minified files", () => {
    const text = `${"x".repeat(20431)}"${FAKE.stripeLive}"`;
    const loc = analyzeSecrets([src(text)]).findings[0]!.locations[0]!;
    expect([loc.line, loc.column]).toEqual([1, 20433]);
    const multi = analyzeSecrets([src(`a\nb\n  "${FAKE.stripeLive}"`)]).findings[0]!.locations[0]!;
    expect([multi.line, multi.column]).toEqual([3, 4]);
    const inline = analyzeSecrets([{ ...src(`\n"${FAKE.stripeLive}"`), startLine: 10 }])
      .findings[0]!.locations[0]!;
    expect(inline.line).toBe(11);
  });

  it("detects the Supabase URL and public key for the RLS reminder", () => {
    const a = analyzeSecrets([src(`"${FAKE.supabaseUrl}" "${FAKE.supabaseAnonJwt}"`)]);
    expect([a.supabaseUrl, a.supabasePublicKey]).toEqual([true, true]);
    const b = analyzeSecrets([src(`"${FAKE.supabaseUrl}" "${FAKE.sbPublishable}"`)]);
    expect(b.supabasePublicKey).toBe(true);
    const c = analyzeSecrets([src(`"${FAKE.supabaseUrl}"`)]);
    expect(c.supabasePublicKey).toBe(false);
  });
});

describe("masking (FR-010)", () => {
  it("shows at most the first 4 and last 4 characters", () => {
    expect(mask("sk_live_ABCDEFGHIJKLMNOP1234")).toBe("sk_l…1234");
    expect(mask("short_value")).toBe("shor…");
  });
  it("never puts a full value in a finding", () => {
    const values = [FAKE.openai, FAKE.stripeLive, FAKE.anthropic, FAKE.awsIdPaired, FAKE.awsSecret];
    const text = `${values.map((v) => `"${v}"`).join(";")};secretAccessKey="${FAKE.awsSecret}"`;
    const json = JSON.stringify(analyzeSecrets([src(text)]).findings);
    for (const v of values) expect(json).not.toContain(v);
  });
});
