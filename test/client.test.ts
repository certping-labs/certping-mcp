import { describe, expect, it } from "vitest";

import {
  checkPqc,
  CHECK_PATH,
  DEFAULT_API_URL,
  hostFromInput,
  resolveApiUrl,
} from "../src/client.js";
import { VERSION } from "../src/version.js";
import { completedAnswer, fakeFetch } from "./helpers.js";

describe("resolveApiUrl", () => {
  it("defaults to the production API", () => {
    expect(resolveApiUrl(undefined)).toBe(DEFAULT_API_URL);
    expect(resolveApiUrl("  ")).toBe(DEFAULT_API_URL);
  });

  it("accepts https and drops a trailing slash", () => {
    expect(resolveApiUrl("https://qa-api.example.net/")).toBe("https://qa-api.example.net");
  });

  it("accepts plain http only to the local machine", () => {
    expect(resolveApiUrl("http://localhost:8080")).toBe("http://localhost:8080");
    expect(() => resolveApiUrl("http://api.example.net")).toThrow(/https/);
  });

  it("refuses a query, credentials or a non-URL", () => {
    expect(() => resolveApiUrl("https://api.example.net/?x=1")).toThrow();
    expect(() => resolveApiUrl("https://user:pw@api.example.net")).toThrow();
    expect(() => resolveApiUrl("not a url")).toThrow(/not a URL/);
  });
});

describe("hostFromInput", () => {
  it.each([
    ["example.com", "example.com"],
    ["  www.example.com ", "www.example.com"],
    ["https://example.com/some/page?q=1", "example.com"],
    ["http://Example.COM", "example.com"],
    ["example.com/path", "example.com"],
    ["https://example.com:443/", "example.com"],
    ["example.com?x=1", "example.com"],
    ["example.com#top", "example.com"],
  ])("%s -> %s", (input, host) => {
    expect(hostFromInput(input)).toEqual({ host });
  });

  it("reports a port other than 443", () => {
    expect(hostFromInput("https://example.com:8443")).toEqual({ port: 8443 });
    expect(hostFromInput("example.com:8443")).toEqual({ port: 8443 });
    expect(hostFromInput("http://example.com:80/")).toEqual({ port: 80 });
  });

  it("passes what is not an http URL through for the API to judge", () => {
    expect(hostFromInput("ftp://example.com")).toEqual({ host: "ftp://example.com" });
    expect(hostFromInput("::1")).toEqual({ host: "::1" });
  });
});

describe("checkPqc", () => {
  const apiUrl = "https://api.example.net";

  it("calls the public endpoint with the host and a User-Agent, and returns the answer and quota", async () => {
    const fake = fakeFetch(200, completedAnswer, {
      "RateLimit-Limit": "5",
      "RateLimit-Remaining": "4",
      "RateLimit-Reset": "60",
    });
    const result = await checkPqc("https://example.com/x", { apiUrl, fetch: fake.fetch });

    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]?.url).toBe(`${apiUrl}${CHECK_PATH}?domain=example.com`);
    const headers = fake.calls[0]?.init?.headers as Record<string, string>;
    expect(headers["User-Agent"]).toBe(`certping-mcp/${VERSION}`);
    expect(fake.calls[0]?.init?.redirect).toBe("error");
    expect(result).toEqual({
      ok: true,
      answer: completedAnswer,
      rateLimit: { limit: 5, remaining: 4, resetSeconds: 60 },
    });
  });

  it("encodes the domain as a query parameter", async () => {
    const fake = fakeFetch(400, {
      error: { code: "INVALID_DOMAIN", message: "Enter a domain name." },
    });
    await checkPqc("a&b=c", { apiUrl, fetch: fake.fetch });
    expect(fake.calls[0]?.url).toBe(`${apiUrl}${CHECK_PATH}?domain=a%26b%3Dc`);
  });

  it("does not call the API for a port other than 443", async () => {
    const fake = fakeFetch(200, completedAnswer);
    const result = await checkPqc("example.com:8443", { apiUrl, fetch: fake.fetch });
    expect(fake.calls).toHaveLength(0);
    expect(result).toMatchObject({ ok: false, code: "PORT_NOT_CHECKED" });
  });

  it("returns the API's error envelope with its retry time", async () => {
    const fake = fakeFetch(
      429,
      {
        error: {
          code: "RATE_LIMIT_EXCEEDED",
          message: "Only 5 post-quantum checks are allowed per minute.",
          retryAfterSeconds: 42,
        },
      },
      { "Retry-After": "42" },
    );
    const result = await checkPqc("example.com", { apiUrl, fetch: fake.fetch });
    expect(result).toEqual({
      ok: false,
      status: 429,
      code: "RATE_LIMIT_EXCEEDED",
      message: "Only 5 post-quantum checks are allowed per minute.",
      retryAfterSeconds: 42,
    });
  });

  it("falls back to Retry-After when the envelope has no retry time", async () => {
    const fake = fakeFetch(
      503,
      { error: { code: "PQC_CHECK_DISABLED", message: "Not available." } },
      { "Retry-After": "30" },
    );
    const result = await checkPqc("example.com", { apiUrl, fetch: fake.fetch });
    expect(result).toMatchObject({ ok: false, status: 503, retryAfterSeconds: 30 });
  });

  it("reports a body that is neither an answer nor an error", async () => {
    const fake = fakeFetch(502, "<html>Bad gateway</html>");
    const result = await checkPqc("example.com", { apiUrl, fetch: fake.fetch });
    expect(result).toMatchObject({ ok: false, status: 502, code: "UNEXPECTED_RESPONSE" });
  });

  it("does not accept a 200 whose body is not a check answer", async () => {
    const fake = fakeFetch(200, { hello: "world" });
    const result = await checkPqc("example.com", { apiUrl, fetch: fake.fetch });
    expect(result).toMatchObject({ ok: false, status: 200, code: "UNEXPECTED_RESPONSE" });
  });

  it("reports a network failure without throwing", async () => {
    const failing = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    const result = await checkPqc("example.com", { apiUrl, fetch: failing });
    expect(result).toMatchObject({ ok: false, status: null, code: "NETWORK_ERROR" });
  });

  it("gives up after its timeout", async () => {
    const hanging = ((_: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      })) as typeof fetch;
    const result = await checkPqc("example.com", { apiUrl, fetch: hanging, timeoutMs: 10 });
    expect(result).toMatchObject({ ok: false, status: null, code: "TIMEOUT" });
  });
});
