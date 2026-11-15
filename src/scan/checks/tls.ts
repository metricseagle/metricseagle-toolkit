import type { CheckOutcome, ScanContext } from "../types.js";

const DAY = 86_400_000;

function skipReason(ctx: ScanContext): string | null {
  if (ctx.local) return "local target";
  if (ctx.finalUrl.protocol !== "https:") return "not HTTPS";
  if (!ctx.page.tls) return "no TLS details";
  return null;
}

interface CertRule {
  rule: string;
  title: string;
  fix: string;
}

function certRule(code: string, host: string): CertRule {
  if (code === "CERT_HAS_EXPIRED") {
    return {
      rule: "cert-expired",
      title: "TLS certificate has expired",
      fix: "Renew the certificate now and turn on automatic renewal.",
    };
  }
  if (code === "CERT_NOT_YET_VALID") {
    return {
      rule: "cert-not-yet-valid",
      title: "TLS certificate is not valid yet",
      fix: "Check the server clock and the certificate's start date, then reinstall the certificate.",
    };
  }
  if (code === "ERR_TLS_CERT_ALTNAME_INVALID" || code.includes("HOSTNAME")) {
    return {
      rule: "cert-hostname-mismatch",
      title: `TLS certificate does not match ${host}`.slice(0, 80),
      fix: "Install a certificate that covers this host name.",
    };
  }
  if (code === "DEPTH_ZERO_SELF_SIGNED_CERT" || code === "SELF_SIGNED_CERT_IN_CHAIN") {
    return {
      rule: "cert-self-signed",
      title: "TLS certificate is self-signed",
      fix: "Replace it with a certificate from a public CA such as Let's Encrypt.",
    };
  }
  return {
    rule: "cert-untrusted",
    title: "TLS certificate is not trusted",
    fix: "Install a certificate from a public CA and serve the full certificate chain.",
  };
}

export function tlsCertificateCheck(ctx: ScanContext, now = Date.now()): CheckOutcome {
  const reason = skipReason(ctx);
  if (reason) return { status: "skipped", reason };
  const info = ctx.page.tls!;
  const validTo = info.validTo ? Date.parse(info.validTo) : NaN;
  const daysToExpiry = Number.isNaN(validTo) ? null : Math.floor((validTo - now) / DAY);
  const measured = { daysToExpiry };

  if (!info.authorized) {
    const r = certRule(info.authorizationError ?? "UNKNOWN", ctx.finalUrl.hostname);
    return {
      status: "failed",
      measured,
      findings: [
        {
          check: "tls-certificate",
          rule: r.rule,
          severity: "critical",
          title: r.title,
          fix: r.fix,
          evidence: info.authorizationError,
          locations: [],
        },
      ],
    };
  }
  if (daysToExpiry !== null && daysToExpiry <= 30) {
    return {
      status: "failed",
      measured,
      findings: [
        {
          check: "tls-certificate",
          rule: "cert-expiring",
          severity: daysToExpiry <= 14 ? "high" : "low",
          title: `TLS certificate expires in ${daysToExpiry} days`,
          fix: "Renew the certificate now and turn on automatic renewal.",
          evidence: info.validTo,
          locations: [],
        },
      ],
    };
  }
  return { status: "passed", measured };
}

export function tlsProtocolCheck(ctx: ScanContext): CheckOutcome {
  const reason = skipReason(ctx);
  if (reason) return { status: "skipped", reason };
  const protocol = ctx.page.tls!.protocol;
  const measured = { protocol };
  if (protocol === "TLSv1" || protocol === "TLSv1.1" || protocol === "SSLv3") {
    return {
      status: "failed",
      measured,
      findings: [
        {
          check: "tls-protocol",
          rule: "tls-outdated",
          severity: "high",
          title: `Server negotiated ${protocol}`,
          fix: "Disable TLS 1.0 and 1.1 and serve TLS 1.2 or 1.3 only.",
          evidence: protocol,
          locations: [],
        },
      ],
    };
  }
  return { status: "passed", measured };
}
