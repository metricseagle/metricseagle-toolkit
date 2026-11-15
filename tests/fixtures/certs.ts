// T014: throwaway test CA and leaf certificates, generated in memory once per test run.
// Nothing key-like is committed to the repository (Constitution VIII).
import "reflect-metadata";
import { webcrypto } from "node:crypto";

type CryptoKey = webcrypto.CryptoKey;
type CryptoKeyPair = webcrypto.CryptoKeyPair;
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as x509 from "@peculiar/x509";

x509.cryptoProvider.set(webcrypto as never);

const ALG = { name: "ECDSA", namedCurve: "P-256" } as const;
const SIGN = { name: "ECDSA", hash: "SHA-256" } as const;
const DAY = 86_400_000;

export type LeafName =
  | "valid"
  | "expired"
  | "not-yet-valid"
  | "wrong-host"
  | "self-signed"
  | "expires-in-10-days"
  | "expires-in-20-days";

export interface Pem {
  cert: string;
  key: string;
}

export interface TestPki {
  caCert: string;
  leaves: Record<LeafName, Pem>;
  /** Path of a temp file holding the CA, for NODE_EXTRA_CA_CERTS. */
  caFile: string;
}

async function keyPair(): Promise<CryptoKeyPair> {
  return (await webcrypto.subtle.generateKey(ALG, true, ["sign", "verify"])) as CryptoKeyPair;
}

async function pemKey(key: CryptoKey): Promise<string> {
  const der = Buffer.from(await webcrypto.subtle.exportKey("pkcs8", key));
  const b64 = der.toString("base64").replace(/(.{64})/g, "$1\n");
  return `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----\n`;
}

const leafExtensions = (names: string[]) => [
  new x509.SubjectAlternativeNameExtension(names.map((value) => ({ type: "dns", value }))),
  new x509.BasicConstraintsExtension(false),
  new x509.KeyUsagesExtension(
    x509.KeyUsageFlags.digitalSignature | x509.KeyUsageFlags.keyEncipherment,
  ),
  new x509.ExtendedKeyUsageExtension([x509.ExtendedKeyUsage.serverAuth]),
];

let cached: Promise<TestPki> | null = null;

export function testPki(): Promise<TestPki> {
  cached ??= build();
  return cached;
}

async function build(): Promise<TestPki> {
  const now = Date.now();
  const caKeys = await keyPair();
  const ca = await x509.X509CertificateGenerator.createSelfSigned({
    name: "CN=metricseagle test CA",
    keys: caKeys,
    notBefore: new Date(now - DAY),
    notAfter: new Date(now + 365 * DAY),
    signingAlgorithm: SIGN,
    extensions: [
      new x509.BasicConstraintsExtension(true, 0, true),
      new x509.KeyUsagesExtension(
        x509.KeyUsageFlags.keyCertSign | x509.KeyUsageFlags.cRLSign,
        true,
      ),
    ],
  });

  const names = ["example.test", "*.example.test"];
  const leaf = async (
    subject: string,
    sans: string[],
    notBefore: number,
    notAfter: number,
    selfSigned = false,
  ): Promise<Pem> => {
    const keys = await keyPair();
    const cert = selfSigned
      ? await x509.X509CertificateGenerator.createSelfSigned({
          name: `CN=${subject}`,
          keys,
          notBefore: new Date(notBefore),
          notAfter: new Date(notAfter),
          signingAlgorithm: SIGN,
          extensions: leafExtensions(sans),
        })
      : await x509.X509CertificateGenerator.create({
          subject: `CN=${subject}`,
          issuer: ca.subject,
          publicKey: keys.publicKey,
          signingKey: caKeys.privateKey,
          notBefore: new Date(notBefore),
          notAfter: new Date(notAfter),
          signingAlgorithm: SIGN,
          extensions: leafExtensions(sans),
        });
    return { cert: cert.toString("pem"), key: await pemKey(keys.privateKey) };
  };

  const leaves: Record<LeafName, Pem> = {
    valid: await leaf("example.test", names, now - DAY, now + 200 * DAY),
    expired: await leaf("example.test", names, now - 100 * DAY, now - 2 * DAY),
    "not-yet-valid": await leaf("example.test", names, now + 5 * DAY, now + 100 * DAY),
    "wrong-host": await leaf("other.invalid", ["other.invalid"], now - DAY, now + 200 * DAY),
    "self-signed": await leaf("example.test", names, now - DAY, now + 200 * DAY, true),
    "expires-in-10-days": await leaf("example.test", names, now - DAY, now + 10 * DAY + 3_600_000),
    "expires-in-20-days": await leaf("example.test", names, now - DAY, now + 20 * DAY + 3_600_000),
  };

  const dir = mkdtempSync(join(tmpdir(), "me-ca-"));
  const caFile = join(dir, "ca.pem");
  const caCert = ca.toString("pem");
  writeFileSync(caFile, caCert);
  return { caCert, leaves, caFile };
}
