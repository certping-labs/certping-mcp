import { describe, expect, it } from "vitest";

import { formatResult, reportUrl } from "../src/format.js";
import { completedAnswer } from "./helpers.js";

describe("formatResult", () => {
  it("summarises a completed check, lists what lost points, and ends with the full JSON", () => {
    const text = formatResult("example.com", {
      ok: true,
      answer: completedAnswer,
      rateLimit: { limit: 5, remaining: 4, resetSeconds: 60 },
    });
    expect(text).toContain("example.com: grade C, score 71/100 (pqc-score-v1).");
    expect(text).toContain(
      "Post-quantum (hybrid ML-KEM) key exchange: yes, X25519MLKEM768 over TLS 1.3.",
    );
    expect(text).toContain("Certificate: ECDSA P-256, trust TRUSTED");
    expect(text).toContain("- NO_LEGACY_TLS (FAIL, 0/15): The server still accepts TLS 1.1");
    expect(text).not.toContain("- TLS13 (");
    expect(text).toContain(`Full report: ${reportUrl("example.com")}`);
    expect(text).toContain("Checks left this window: 4 of 5.");
    const json = text.slice(text.indexOf("Full result (JSON):") + "Full result (JSON):".length);
    expect(JSON.parse(json)).toEqual(completedAnswer);
  });

  it("names a grade cap and a classical key exchange", () => {
    const text = formatResult("example.com", {
      ok: true,
      rateLimit: null,
      answer: {
        ...completedAnswer,
        keyExchange: "x25519",
        postQuantumKeyExchange: false,
        gradeCap: "NO_PQ_KEY_EXCHANGE",
      },
    });
    expect(text).toContain("Grade capped by NO_PQ_KEY_EXCHANGE.");
    expect(text).toContain("no, the server chose x25519 over TLS 1.3");
    expect(text).not.toContain("Checks left");
  });

  it("explains an outcome without a score", () => {
    const text = formatResult("example.com", {
      ok: true,
      rateLimit: null,
      answer: {
        ...completedAnswer,
        outcome: "UNREACHABLE",
        tlsVersion: null,
        keyExchange: null,
        postQuantumKeyExchange: false,
        certificate: null,
        score: null,
        grade: null,
        method: null,
        checks: [],
      },
    });
    expect(text).toContain("example.com: not scored, nothing answered on port 443 in time.");
    expect(text).not.toMatch(/grade [A-F]/);
  });

  it("says why the check did not run and when to retry", () => {
    const text = formatResult("example.com", {
      ok: false,
      status: 429,
      code: "RATE_LIMIT_EXCEEDED",
      message: "Only 5 post-quantum checks are allowed per minute.",
      retryAfterSeconds: 42,
    });
    expect(text).toContain(
      "did not run: Only 5 post-quantum checks are allowed per minute. (RATE_LIMIT_EXCEEDED)",
    );
    expect(text).toContain("Retry after 42 seconds.");
    expect(text).toContain("50 a day");
  });
});

describe("reportUrl", () => {
  it("links to the certping.com check page for the domain", () => {
    expect(reportUrl("xn--bcher-kva.de")).toBe(
      "https://www.certping.com/tools/post-quantum-check/?domain=xn--bcher-kva.de",
    );
  });
});
