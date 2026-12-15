# CertPing MCP server

An [MCP](https://modelcontextprotocol.io) server that lets AI assistants run CertPing's free
[post-quantum TLS check](https://www.certping.com/tools/post-quantum-check/). Ask your assistant
"is example.com post-quantum ready?" and it checks whether the site's HTTPS server negotiates the hybrid
post-quantum key exchange X25519MLKEM768, which TLS versions and ciphers it accepts, and its certificate, scored
0 to 100 with a grade from A+ to F.

No account or API key is needed.

## Install

It runs on your computer with Node.js 20 or later, started by your MCP client.

**Claude Code**

```bash
claude mcp add certping -- npx -y @certping/mcp
```

**Claude Desktop, Cursor and other clients** that take a JSON configuration
(`claude_desktop_config.json`, `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "certping": {
      "command": "npx",
      "args": ["-y", "@certping/mcp"]
    }
  }
}
```

**VS Code** (`.vscode/mcp.json`):

```json
{
  "servers": {
    "certping": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@certping/mcp"]
    }
  }
}
```

## Tool

| Tool                  | What it does                                                                                                                                                                                   |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check_pqc_readiness` | Checks one host on port 443. Takes `domain`, such as `example.com`; a URL is reduced to its host. Returns a plain summary, a link to the full report on certping.com, and the API's full JSON. |

The tool is read-only. The score method (`pqc-score-v1`), every field and every error are described in the
[post-quantum check API documentation](https://docs.certping.com/docs/developers/pqc-check/).

## What it sends, and limits

The server calls CertPing's public API, `GET https://api.certping.com/api/v1/public/pqc-check?domain=...`, from
your computer. CertPing sees the host name you check and your IP address; CertPing's servers then open up to four
TLS handshakes with that host. Nothing else leaves your computer.

The free check allows **5 checks a minute and 50 a day per IP address**, and keeps completed results for 10
minutes. When a limit is reached the tool says how long to wait.

## Settings

| Environment variable | Default                    | Purpose                                                   |
| -------------------- | -------------------------- | --------------------------------------------------------- |
| `CERTPING_API_URL`   | `https://api.certping.com` | The API to call. Must be https (plain http to localhost). |

## Development

```bash
npm ci
npm run check   # typecheck, format check, tests, build
```

Run the built server with the MCP Inspector: `npx @modelcontextprotocol/inspector node dist/index.js`.

Releases: bump the version in `package.json`, `src/version.ts` and `server.json` (a test keeps them equal), merge,
then push the tag `v<version>`. The Publish workflow publishes to npm with provenance and lists the release in the
MCP Registry as `io.github.certping-labs/certping-mcp`.

## License

Apache-2.0. See [LICENSE](LICENSE).
