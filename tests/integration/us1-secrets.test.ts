// T021: spec US1 scenarios 1-4 and 6, FR-008.
import { describe, expect, it } from "vitest";
import { FAKE } from "../fixtures/fake.js";
import { clean, leaky, placeholders, supabaseAnon } from "../fixtures/sites/index.js";
import { check, rules, scanSite, site } from "./helpers.js";

describe("US1: leaked secret keys", () => {
  it("reports one finding per planted key with the right severity", async () => {
    const r = await scanSite(await site(leaky));
    expect(rules(r, "secrets").sort()).toEqual(
      [
        "anthropic-api-key:critical",
        "aws-access-key-id:high",
        "aws-access-key-pair:critical",
        "openai-api-key:critical",
        "openai-api-key:critical",
        "stripe-live-secret:critical",
        "stripe-live-secret:critical",
        "stripe-test-secret:high",
        "supabase-service-role:critical",
        "supabase-service-role:critical",
      ].sort(),
    );
  });

  it("finds keys in inline scripts, external bundles and imported chunks", async () => {
    const r = await scanSite(await site(leaky));
    const where = (rule: string) =>
      r.findings
        .filter((f) => f.rule === rule)
        .flatMap((f) => f.locations.map((l) => new URL(l.url).pathname));
    expect(where("aws-access-key-pair")).toEqual(["/assets/aws.js"]);
    expect(where("anthropic-api-key")).toEqual(["/assets/app.js"]);
    expect(where("openai-api-key")).toContain("/");
    expect(r.requests.find((q) => q.url.endsWith("/assets/aws.js"))!.purpose).toBe("import");
  });

  it("merges the same key found in two files into one finding with both locations", async () => {
    const r = await scanSite(await site(leaky));
    const stripe = r.findings.find(
      (f) => f.rule === "stripe-live-secret" && f.title.includes("secret key"),
    )!;
    expect(stripe.locations.map((l) => new URL(l.url).pathname).sort()).toEqual([
      "/assets/app.js",
      "/assets/vendor.js",
    ]);
    expect(stripe.evidence).toBe(`${FAKE.stripeLive.slice(0, 4)}…${FAKE.stripeLive.slice(-4)}`);
  });

  it("never requests third-party scripts and lists them as skipped", async () => {
    const s = await site(leaky);
    const r = await scanSite(s);
    expect(r.skippedResources).toContainEqual({
      url: "https://cdn.other.test/widget.js",
      reason: "other origin",
    });
    expect(r.requests.some((q) => q.url.includes("cdn.other.test"))).toBe(false);
  });

  it("drops placeholders", async () => {
    const r = await scanSite(await site(placeholders));
    expect(rules(r, "secrets")).toEqual([]);
    expect(check(r, "secrets").status).toBe("passed");
  });

  it("gives one info RLS reminder for a Supabase URL and anon key, without contacting Supabase", async () => {
    const s = await site(supabaseAnon);
    for (const path of ["/", "/new"]) {
      const r = await scanSite(s, path);
      expect(rules(r)).toContain("supabase-anon-rls:info");
      expect(rules(r, "supabase-rls")).toHaveLength(1);
      expect(r.requests.some((q) => q.url.includes("supabase.co"))).toBe(false);
      expect(r.score).toBe(100);
    }
  });

  it("passes the secret check on a clean site", async () => {
    const r = await scanSite(await site(clean));
    expect(check(r, "secrets").status).toBe("passed");
    expect(check(r, "supabase-rls").status).toBe("passed");
  });
});
