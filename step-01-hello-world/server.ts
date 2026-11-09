import { McpServer } from "@modelcontextprotocol/server";

// Called once per request. Building a new server each time means no state
// can leak from one request (or one user) to the next.
export function createServer(): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-01", version: "0.1.0" });

  // The greet and get_time tools are registered here in instruction 3.

  return server;
}
