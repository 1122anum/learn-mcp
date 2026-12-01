# Step 01 notes

**Live MCP URL:** https://learn-mcp-step-01.anum-babar-mcp.workers.dev/mcp

## What this is

A minimal, stateless remote MCP server for Stockroom on Cloudflare Workers, served at `/mcp` over Streamable HTTP with Cloudflare's `createMcpHandler` and MCP SDK v2. It has two read-only tools:

- `greet`: takes a required `name` and returns a friendly greeting.
- `get_time`: takes an optional IANA `timezone` (default UTC) and returns the current time; an unknown timezone returns a recoverable error.

## Files

- `src/index.ts`: the Worker entry point. Creates the MCP handler once and passes every request to it.
- `src/server.ts`: the factory. Builds a fresh `McpServer` for each request, so nothing is shared between requests.
- `src/tools.ts`: the `greet` and `get_time` tools, with Zod input and output schemas and read-only annotations.
- `test/stateless.test.ts`: sends 20 concurrent `greet` calls and checks each reply carries its own name.
- `wrangler.jsonc`: Worker name `learn-mcp-step-01`, compatibility date, observability.

## Run it locally

```bash
cd step-01-hello-world
npm install
npm run typecheck
npm run dev                         # serves http://localhost:8787/mcp
npx @modelcontextprotocol/inspector # in a second terminal
```

In the Inspector, choose **Streamable HTTP**, enter `http://localhost:8787/mcp`, connect, then list tools and call `greet` and `get_time`.

## Test

```bash
npm test
```

**Why the server is built inside the factory.** If one `McpServer` were created at module level, every request handled by that Worker isolate would share it. Concurrent requests could interfere with each other's in-flight state, any data a tool stored on the server would leak from one user to the next, and the SDK can refuse to connect a server that is already connected to another transport. A fresh server per request keeps each call isolated, which is what the concurrency test checks.

## Deploy

```bash
npx wrangler login
npm run deploy
```

Wrangler prints the `*.workers.dev` URL. Add `/mcp` to it and paste it at the top of this file.

## Connect

- **claude.ai / Claude Desktop:** Settings → Connectors → Add custom connector → paste the `/mcp` URL. Test prompt: "Use the greet tool to say hello to Ayesha."
- **ChatGPT:** Settings → Apps / Plugins → enable developer mode → create a custom MCP server with the `/mcp` URL, no auth. Test prompt: "@learn-mcp-step-01 greet Ayesha."

Save the screenshots as `claude.png` and `chatgpt.png` in this folder.
