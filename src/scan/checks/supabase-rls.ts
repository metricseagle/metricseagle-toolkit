import type { CheckOutcome, ScanContext } from "../types.js";
import { secretsFor } from "./secrets.js";

/** FR-013: a reminder only. No request is ever sent to the Supabase project. */
export function supabaseRlsCheck(ctx: ScanContext): CheckOutcome {
  const { supabaseUrl, supabasePublicKey } = secretsFor(ctx);
  if (!supabaseUrl || !supabasePublicKey) return { status: "passed" };
  return {
    status: "failed",
    findings: [
      {
        check: "supabase-rls",
        rule: "supabase-anon-rls",
        severity: "info",
        title: "Supabase anon key found: check Row Level Security",
        fix: "Enable Row Level Security on every table and test each policy as an anonymous user.",
        evidence: null,
        locations: [],
      },
    ],
  };
}
