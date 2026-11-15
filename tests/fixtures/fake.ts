// Fake secret values in each provider's documented shape, assembled at runtime from parts so
// the repository never contains a literal that secret scanners flag (tasks.md, Notes).
const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** Deterministic pseudo-random string (same output in every run, so reports are comparable). */
export function rand(length: number, seed: number, alphabet = ALNUM): string {
  // xorshift32: every bit is well mixed, unlike an LCG's low bits.
  let x = (seed * 0x9e3779b1 + 0x7f4a7c15) >>> 0 || 1;
  let out = "";
  for (let i = 0; i < length; i++) {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    out += alphabet[x % alphabet.length];
  }
  return out;
}

const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

export function jwt(payload: Record<string, unknown>, seed: number): string {
  return [b64url({ alg: "HS256", typ: "JWT" }), b64url(payload), rand(43, seed, `${ALNUM}-_`)].join(
    ".",
  );
}

const join = (...parts: string[]) => parts.join("");

export const FAKE = {
  openai: join("sk-", "proj-", rand(48, 1, `${ALNUM}_-`)),
  openaiLegacy: join("sk-", rand(48, 2)),
  anthropic: join("sk-", "ant-", "api03-", rand(93, 3, `${ALNUM}_-`), "AA"),
  stripeLive: join("sk", "_live_", rand(99, 4)),
  stripeRestricted: join("rk", "_live_", rand(99, 5)),
  stripeTest: join("sk", "_test_", rand(99, 6)),
  stripePublishable: join("pk", "_live_", rand(99, 7)),
  sbSecret: join("sb", "_secret_", rand(32, 8, `${ALNUM}_-`)),
  sbPublishable: join("sb", "_publishable_", rand(32, 9, `${ALNUM}_-`)),
  supabaseServiceJwt: jwt(
    {
      iss: "supabase",
      ref: "abcdefghijklmnopqrst",
      role: "service_role",
      iat: 1700000000,
      exp: 2000000000,
    },
    10,
  ),
  supabaseAnonJwt: jwt(
    {
      iss: "supabase",
      ref: "abcdefghijklmnopqrst",
      role: "anon",
      iat: 1700000000,
      exp: 2000000000,
    },
    11,
  ),
  supabaseUrl: join("https://", "abcdefghijklmnopqrst", ".supabase.co"),
  awsIdAlone: join("AK", "IA", rand(16, 12, "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567")),
  awsIdPaired: join("AK", "IA", rand(16, 13, "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567")),
  awsSecret: rand(40, 14, `${ALNUM}/+`),
} as const;

export const PLACEHOLDERS = {
  stripeX: join("sk", "_live_", "x".repeat(24)),
  awsExample: join("AKIA", "IOSFODNN7", "EXAMPLE"),
  openaiYourKey: join("sk-", "proj-", "YOUR_KEY_HERE_YOUR_KEY_HERE_000"),
  repeated: join("sk", "_live_", "a".repeat(30)),
  lowEntropy: join("sk", "_live_", "ab".repeat(15)),
} as const;

/** Every real-looking fake value, for "never printed in full" assertions (SC-002). */
export const ALL_FAKE_VALUES: string[] = [
  FAKE.openai,
  FAKE.openaiLegacy,
  FAKE.anthropic,
  FAKE.stripeLive,
  FAKE.stripeRestricted,
  FAKE.stripeTest,
  FAKE.sbSecret,
  FAKE.supabaseServiceJwt,
  FAKE.awsIdAlone,
  FAKE.awsIdPaired,
  FAKE.awsSecret,
];
