import { readFileSync } from "node:fs";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";

import { createServer, TOOL_NAME } from "../src/server.js";
import { VERSION } from "../src/version.js";
import { completedAnswer, fakeFetch } from "./helpers.js";

async function connect(fetchImpl: typeof fetch): Promise<Client> {
  const server = createServer({ apiUrl: "https://api.example.net", fetch: fetchImpl });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientTransport);
  return client;
}

describe("MCP server", () => {
  it("lists one read-only tool taking a domain", async () => {
    const client = await connect(fakeFetch(200, completedAnswer).fetch);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual([TOOL_NAME]);
    const tool = tools[0]!;
    expect(tool.inputSchema.required).toEqual(["domain"]);
    expect(tool.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: true,
    });
    expect(client.getServerVersion()).toMatchObject({ name: "certping", version: VERSION });
  });

  it("returns the summary text and the API's answer as structured content", async () => {
    const fake = fakeFetch(200, completedAnswer);
    const client = await connect(fake.fetch);
    const result = await client.callTool({ name: TOOL_NAME, arguments: { domain: "example.com" } });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(completedAnswer);
    const content = result.content as Array<{ type: string; text: string }>;
    expect(content[0]?.text).toContain("grade C, score 71/100");
    expect(fake.calls).toHaveLength(1);
  });

  it("marks a refused check as a tool error", async () => {
    const client = await connect(
      fakeFetch(400, {
        error: { code: "INVALID_DOMAIN", message: "Enter a domain name such as certping.com." },
      }).fetch,
    );
    const result = await client.callTool({ name: TOOL_NAME, arguments: { domain: "localhost" } });
    expect(result.isError).toBe(true);
    const content = result.content as Array<{ type: string; text: string }>;
    expect(content[0]?.text).toContain("INVALID_DOMAIN");
    expect(result.structuredContent).toBeUndefined();
  });
});

describe("version", () => {
  it("matches package.json and server.json", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    const server = JSON.parse(readFileSync(new URL("../server.json", import.meta.url), "utf8"));
    expect(VERSION).toBe(pkg.version);
    expect(server.version).toBe(pkg.version);
    expect(server.packages[0].version).toBe(pkg.version);
    expect(server.packages[0].identifier).toBe(pkg.name);
    expect(server.name).toBe(pkg.mcpName);
  });
});
