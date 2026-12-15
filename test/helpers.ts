import { readFileSync } from "node:fs";

import type { PqcCheckAnswer } from "../src/client.js";

export const completedAnswer = JSON.parse(
  readFileSync(new URL("./fixtures/completed.json", import.meta.url), "utf8"),
) as PqcCheckAnswer;

export interface Recorded {
  url: string;
  init: RequestInit | undefined;
}

/** A fetch that answers every call with the given status, body and headers, and records what it was asked. */
export function fakeFetch(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): { fetch: typeof fetch; calls: Recorded[] } {
  const calls: Recorded[] = [];
  const impl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    calls.push({ url: String(input), init });
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return new Response(text, {
      status,
      headers: { "Content-Type": "application/json", ...headers },
    });
  };
  return { fetch: impl as typeof fetch, calls };
}
