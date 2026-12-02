import { McpServer } from "@modelcontextprotocol/server";
import { registerTools } from "./tools";

// Called once per request. Building a new server each time means no state
// can leak from one request (or one user) to the next.
export function createServer(): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-02", version: "0.1.0" });

  registerTools(server);

  return server;
}
