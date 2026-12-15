import type { CheckResult, PqcCertificate, PqcCheckAnswer } from "./client.js";

export const REPORT_URL = "https://www.certping.com/tools/post-quantum-check/";
export const DOCS_URL = "https://docs.certping.com/docs/developers/pqc-check/";

/** The certping.com page showing the same check, which the assistant can offer as the full report. */
export function reportUrl(domain: string): string {
  return `${REPORT_URL}?${new URLSearchParams({ domain })}`;
}

const OUTCOME_TEXT: Record<string, string> = {
  NO_ADDRESS: "the name has no A or AAAA record, so there is no server to check.",
  NOT_PUBLIC:
    "the name resolves to an address that is not public (private, loopback or reserved), so CertPing did not connect.",
  UNREACHABLE: "nothing answered on port 443 in time.",
  HANDSHAKE_FAILED:
    "a server answered on port 443, but no TLS handshake both sides support completed (TLS below 1.2, RSA key exchange only, or not TLS).",
};

function describeKey(certificate: PqcCertificate): string {
  const size =
    certificate.curve ?? (certificate.keyBits !== null ? `${certificate.keyBits}-bit` : null);
  return [certificate.keyAlgorithm, size].filter(Boolean).join(" ");
}

function completed(answer: PqcCheckAnswer): string[] {
  const lines = [
    `${answer.domain}: grade ${answer.grade ?? "?"}, score ${answer.score ?? "?"}/100 (${answer.method ?? "unknown method"}).`,
  ];
  if (answer.gradeCap) {
    lines.push(`Grade capped by ${answer.gradeCap}.`);
  }
  const exchange = answer.postQuantumKeyExchange
    ? `yes, ${answer.keyExchange} over ${answer.tlsVersion}`
    : `no, the server chose ${answer.keyExchange ?? "no group CertPing offered"} over ${answer.tlsVersion}`;
  lines.push(`Post-quantum (hybrid ML-KEM) key exchange: ${exchange}.`);
  if (answer.certificate) {
    const c = answer.certificate;
    lines.push(
      `Certificate: ${describeKey(c)}, trust ${c.trust}, NIST IR 8547 status ${c.quantumStatus}` +
        (c.quantumVulnerable
          ? ", breakable by a large quantum computer like every certificate browsers accept today."
          : "."),
    );
  }
  const attention = answer.checks.filter((check) =>
    ["FAIL", "WARN", "NOT_TESTED"].includes(check.status),
  );
  if (attention.length > 0) {
    lines.push("", "Checks that lost points or need attention:");
    for (const check of attention) {
      lines.push(
        `- ${check.id} (${check.status}, ${check.points}/${check.maxPoints}): ${check.detail}`,
      );
    }
  }
  return lines;
}

/** The text an assistant reads: a plain summary first, then the API's full answer as JSON. */
export function formatResult(input: string, result: CheckResult): string {
  if (!result.ok) {
    const lines = [
      `CertPing's post-quantum check of ${input} did not run: ${result.message} (${result.code})`,
    ];
    if (result.retryAfterSeconds !== null) {
      lines.push(`Retry after ${result.retryAfterSeconds} seconds.`);
    }
    if (result.code === "RATE_LIMIT_EXCEEDED") {
      lines.push("The free check allows 5 checks a minute and 50 a day per IP address.");
    }
    return lines.join("\n");
  }
  const answer = result.answer;
  const lines =
    answer.outcome === "HANDSHAKE_COMPLETED"
      ? completed(answer)
      : [
          `${answer.domain}: not scored, ${OUTCOME_TEXT[answer.outcome] ?? `the check ended with ${answer.outcome}.`}`,
        ];
  lines.push(
    "",
    `Checked ${answer.checkedAt} from CertPing, port 443 only. Full report: ${reportUrl(answer.domain)}`,
    `Score method: ${DOCS_URL}#score`,
  );
  if (result.rateLimit) {
    lines.push(
      `Checks left this window: ${result.rateLimit.remaining} of ${result.rateLimit.limit}.`,
    );
  }
  lines.push("", "Full result (JSON):", JSON.stringify(answer, null, 2));
  return lines.join("\n");
}
