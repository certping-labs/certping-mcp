import { VERSION } from "./version.js";

export const DEFAULT_API_URL = "https://api.certping.com";
export const CHECK_PATH = "/api/v1/public/pqc-check";
/** The API answers within about 12 seconds plus its own queueing; past this the call is abandoned. */
export const REQUEST_TIMEOUT_MS = 30_000;
const MAX_DOMAIN_LENGTH = 253;

export type Outcome =
  "HANDSHAKE_COMPLETED" | "NO_ADDRESS" | "NOT_PUBLIC" | "UNREACHABLE" | "HANDSHAKE_FAILED";

export interface PqcCheckItem {
  id: string;
  status: "PASS" | "WARN" | "FAIL" | "INFO" | "NOT_TESTED";
  points: number;
  maxPoints: number;
  detail: string;
  value: string | null;
}

export interface PqcCertificate {
  keyAlgorithm: string;
  keyBits: number | null;
  curve: string | null;
  trust: string;
  quantumStatus: string;
  quantumVulnerable: boolean;
}

/** The API's 200 body (docs.certping.com/docs/developers/pqc-check). Unknown fields are kept as they come. */
export interface PqcCheckAnswer {
  domain: string;
  checkedAt: string;
  outcome: Outcome;
  tlsVersion: string | null;
  keyExchange: string | null;
  postQuantumKeyExchange: boolean;
  certificate: PqcCertificate | null;
  score: number | null;
  grade: string | null;
  gradeCap: string | null;
  method: string | null;
  checks: PqcCheckItem[];
  [extra: string]: unknown;
}

export interface RateLimit {
  limit: number;
  remaining: number;
  resetSeconds: number;
}

export type CheckResult =
  | { ok: true; answer: PqcCheckAnswer; rateLimit: RateLimit | null }
  | {
      ok: false;
      /** HTTP status, or null when no answer arrived. */
      status: number | null;
      /** The API's error code, or NETWORK_ERROR, TIMEOUT, UNEXPECTED_RESPONSE or PORT_NOT_CHECKED from this client. */
      code: string;
      message: string;
      retryAfterSeconds: number | null;
    };

export interface ClientOptions {
  apiUrl: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/**
 * The API base URL from CERTPING_API_URL, or the production API. Only https is accepted, except plain http to the
 * local machine for development, so a misconfiguration cannot send checks in clear text.
 */
export function resolveApiUrl(raw: string | undefined): string {
  if (raw === undefined || raw.trim() === "") {
    return DEFAULT_API_URL;
  }
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error(`CERTPING_API_URL is not a URL: ${raw}`);
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new Error("CERTPING_API_URL must use https (http only for localhost)");
  }
  if (url.search || url.hash || url.username || url.password) {
    throw new Error(
      "CERTPING_API_URL must be an origin with an optional path, without query or credentials",
    );
  }
  return url.href.replace(/\/+$/, "");
}

/**
 * What an assistant passed, reduced to the host the API checks: a URL such as https://example.com/page gives
 * example.com. Anything else is passed through unchanged for the API to accept or refuse.
 */
export function hostFromInput(input: string): { host: string } | { port: number } {
  const trimmed = input.trim();
  const looksLikeUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) || /[/:?#]/.test(trimmed);
  if (!looksLikeUrl) {
    return { host: trimmed };
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return { host: trimmed };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { host: trimmed };
  }
  const explicitPort = /^(?:[a-z][a-z0-9+.-]*:\/\/)?[^/?#]*:(\d+)(?:[/?#]|$)/i.exec(trimmed)?.[1];
  const port = url.port !== "" ? url.port : explicitPort;
  if (port !== undefined && Number(port) !== 443) {
    return { port: Number(port) };
  }
  return { host: url.hostname };
}

function intHeader(headers: Headers, name: string): number | null {
  const raw = headers.get(name);
  if (raw === null || !/^\d+$/.test(raw.trim())) {
    return null;
  }
  return Number(raw.trim());
}

function rateLimitOf(headers: Headers): RateLimit | null {
  const limit = intHeader(headers, "RateLimit-Limit");
  const remaining = intHeader(headers, "RateLimit-Remaining");
  const resetSeconds = intHeader(headers, "RateLimit-Reset");
  if (limit === null || remaining === null || resetSeconds === null) {
    return null;
  }
  return { limit, remaining, resetSeconds };
}

function isAnswer(body: unknown): body is PqcCheckAnswer {
  if (typeof body !== "object" || body === null) {
    return false;
  }
  const b = body as Record<string, unknown>;
  return typeof b.domain === "string" && typeof b.outcome === "string" && Array.isArray(b.checks);
}

function errorOf(
  body: unknown,
): { code: string; message: string; retryAfterSeconds: number | null } | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const error = (body as { error?: unknown }).error;
  if (typeof error !== "object" || error === null) {
    return null;
  }
  const e = error as Record<string, unknown>;
  if (typeof e.code !== "string" || typeof e.message !== "string") {
    return null;
  }
  return {
    code: e.code,
    message: e.message,
    retryAfterSeconds: typeof e.retryAfterSeconds === "number" ? e.retryAfterSeconds : null,
  };
}

/** Runs CertPing's public post-quantum check of one host. Never throws: every failure is a CheckResult. */
export async function checkPqc(domainInput: string, options: ClientOptions): Promise<CheckResult> {
  const parsed = hostFromInput(domainInput);
  if ("port" in parsed) {
    return {
      ok: false,
      status: null,
      code: "PORT_NOT_CHECKED",
      message: `The check covers port 443 only, not port ${parsed.port}. Pass the host name alone.`,
      retryAfterSeconds: null,
    };
  }
  const domain = parsed.host.slice(0, MAX_DOMAIN_LENGTH + 1);
  const url = `${options.apiUrl}${CHECK_PATH}?${new URLSearchParams({ domain })}`;
  const doFetch = options.fetch ?? fetch;

  let response: Response;
  try {
    response = await doFetch(url, {
      method: "GET",
      headers: { Accept: "application/json", "User-Agent": `certping-mcp/${VERSION}` },
      redirect: "error",
      signal: AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut =
      error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return {
      ok: false,
      status: null,
      code: timedOut ? "TIMEOUT" : "NETWORK_ERROR",
      message: timedOut
        ? "CertPing's check did not answer in time. Try again in a moment."
        : `Could not reach CertPing's API (${error instanceof Error ? error.message : String(error)}).`,
      retryAfterSeconds: null,
    };
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (response.status === 200 && isAnswer(body)) {
    return { ok: true, answer: body, rateLimit: rateLimitOf(response.headers) };
  }
  const error = errorOf(body);
  if (error !== null) {
    return {
      ok: false,
      status: response.status,
      ...error,
      retryAfterSeconds: error.retryAfterSeconds ?? intHeader(response.headers, "Retry-After"),
    };
  }
  return {
    ok: false,
    status: response.status,
    code: "UNEXPECTED_RESPONSE",
    message: `CertPing's API answered HTTP ${response.status} without a result. Try again later.`,
    retryAfterSeconds: intHeader(response.headers, "Retry-After"),
  };
}
