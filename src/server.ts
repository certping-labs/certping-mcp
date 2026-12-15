import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { checkPqc, type ClientOptions } from "./client.js";
import { formatResult } from "./format.js";
import { VERSION } from "./version.js";

export const TOOL_NAME = "check_pqc_readiness";

const DESCRIPTION = [
  "Check whether a website's HTTPS server is ready for post-quantum cryptography, using CertPing's free public check.",
  "CertPing's servers open up to four TLS handshakes with the host on port 443 and report whether it negotiates the",
  "hybrid post-quantum key exchange X25519MLKEM768, which TLS versions and ciphers it accepts, and its certificate,",
  "scored 0 to 100 with a grade (A+ to F, method pqc-score-v1).",
  "Use it when the user asks whether a site or domain is post-quantum or quantum-safe, uses ML-KEM, or how its TLS",
  "scores. Pass a host name such as example.com; a URL is reduced to its host. Takes up to about 15 seconds.",
  "Limited to 5 checks a minute and 50 a day per IP address; results are cached for 10 minutes.",
].join(" ");

export function createServer(client: ClientOptions): McpServer {
  const server = new McpServer({ name: "certping", title: "CertPing", version: VERSION });

  server.registerTool(
    TOOL_NAME,
    {
      title: "Check post-quantum TLS readiness",
      description: DESCRIPTION,
      inputSchema: {
        domain: z
          .string()
          .min(1)
          .max(2048)
          .describe(
            "The host to check, such as example.com or www.example.com. Port 443 is checked.",
          ),
      },
      annotations: {
        title: "Check post-quantum TLS readiness",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ domain }): Promise<CallToolResult> => {
      const result = await checkPqc(domain, client);
      const text = formatResult(domain.trim(), result);
      if (!result.ok) {
        return { isError: true, content: [{ type: "text", text }] };
      }
      return {
        content: [{ type: "text", text }],
        structuredContent: result.answer,
      };
    },
  );

  return server;
}
