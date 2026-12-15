#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { resolveApiUrl } from "./client.js";
import { createServer } from "./server.js";

async function main(): Promise<void> {
  const server = createServer({ apiUrl: resolveApiUrl(process.env.CERTPING_API_URL) });
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  console.error(`certping-mcp: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
