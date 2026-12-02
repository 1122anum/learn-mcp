import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server";

// Created once, when the Worker starts. The handler keeps no request data:
// for every request it calls createServer to build a fresh McpServer.
// It serves the MCP endpoint at /mcp (the handler's default route).
const handler = createMcpHandler(createServer);

// Export an object with fetch, not the handler itself: Wrangler treats a
// function default export as a WorkerEntrypoint class.
export default {
  fetch(request, env, ctx) {
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
