import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

// The 2026-07-28 spec has no initialize handshake, so every request carries
// its own protocol version and client details in _meta and in headers.
const PROTOCOL_VERSION = "2026-07-28";

function callGreet(id: number, name: string): Promise<Response> {
  return exports.default.fetch("http://localhost/mcp", {
    method: "POST",
    headers: {
      // A real client always sends Host. This call goes straight to the Worker
      // without a network hop, so nothing adds it for us, and the handler's
      // DNS-rebinding check rejects a request with no Host header (403).
      Host: "localhost",
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": PROTOCOL_VERSION,
      "Mcp-Method": "tools/call",
      "Mcp-Name": "greet",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: {
        name: "greet",
        arguments: { name },
        _meta: {
          "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
          "io.modelcontextprotocol/clientCapabilities": {},
          "io.modelcontextprotocol/clientInfo": { name: "stateless-test", version: "0.0.0" },
        },
      },
    }),
  });
}

// The server may answer with plain JSON or with a short SSE stream; read either.
async function readJsonRpc(response: Response): Promise<{
  id: number;
  result?: { structuredContent?: { greeting?: string } };
  error?: unknown;
}> {
  const text = await response.text();
  if (response.headers.get("content-type")?.includes("text/event-stream")) {
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice("data:".length).trim())
      .at(-1);
    return JSON.parse(data ?? "{}");
  }
  return JSON.parse(text);
}

describe("stateless /mcp", () => {
  it("answers 20 concurrent greet calls, each with its own name", async () => {
    const names = Array.from({ length: 20 }, (_, i) => `Customer ${i + 1}`);

    const responses = await Promise.all(names.map((name, i) => callGreet(i + 1, name)));
    // Keep a copy of each raw body, so a failure message shows the server's reason.
    const texts = await Promise.all(responses.map((r) => r.clone().text()));
    const bodies = await Promise.all(responses.map(readJsonRpc));

    bodies.forEach((body, i) => {
      expect(responses[i]!.status, texts[i]).toBe(200);
      expect(body.error).toBeUndefined();
      expect(body.id).toBe(i + 1);
      // Each reply must name its own caller, never another request's name.
      expect(body.result?.structuredContent?.greeting).toBe(
        `Hello, ${names[i]}! Welcome to Stockroom.`,
      );
    });
  });
});
