import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

// The 2026-07-28 spec has no initialize handshake, so every request carries
// its own protocol version and client details in _meta and in headers.
const PROTOCOL_VERSION = "2026-07-28";

interface ToolResult {
  content?: { type: string; text?: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

function callTool(id: number, name: string, args: Record<string, unknown>): Promise<Response> {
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
      "Mcp-Name": name,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: {
        name,
        arguments: args,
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
async function readJsonRpc(response: Response): Promise<{ id: number; result?: ToolResult; error?: unknown }> {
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

// Calls a tool and returns its result, failing the test with the server's
// own reason if the HTTP or JSON-RPC layer reports an error.
async function call(id: number, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  const response = await callTool(id, name, args);
  const raw = await response.clone().text();
  expect(response.status, raw).toBe(200);
  const body = await readJsonRpc(response);
  expect(body.error, raw).toBeUndefined();
  expect(body.id).toBe(id);
  return body.result ?? {};
}

// The notes tools return the note as structuredContent.
function noteFrom(result: ToolResult): { id: string; account: string; text: string } {
  return result.structuredContent as { id: string; account: string; text: string };
}

describe("stateless /mcp with notes in KV", () => {
  it("handles 20 concurrent create_note calls, then reads each note back", async () => {
    const accounts = Array.from({ length: 20 }, (_, i) => `Customer ${i + 1}`);

    const created = await Promise.all(
      accounts.map((account, i) =>
        call(i + 1, "create_note", { account, type: "call", text: `Spoke to ${account}.` }),
      ),
    );
    const notes = created.map(noteFrom);

    // Each reply belongs to its own caller, never to another request.
    notes.forEach((note, i) => {
      expect(note.account).toBe(accounts[i]);
      expect(note.id).toMatch(/^note_[a-z0-9]{12}$/);
    });

    // A later request (possibly another copy of the Worker) finds each note in KV.
    const read = await Promise.all(notes.map((note, i) => call(100 + i, "get_note", { id: note.id })));
    read.forEach((result, i) => {
      expect(result.isError).toBeFalsy();
      expect(noteFrom(result).text).toBe(`Spoke to ${accounts[i]}.`);
    });
  });

  it("returns a text summary that carries the note ID", async () => {
    const result = await call(1, "create_note", { account: "Lahore Traders", type: "meeting", text: "Met the buyer." });
    const note = noteFrom(result);
    // Clients that ignore structuredContent still get the ID from the text.
    expect(result.content?.[0]?.text).toContain(note.id);
  });

  it("deletes a note, after which get_note reports it missing", async () => {
    const note = noteFrom(await call(1, "create_note", { account: "Karachi Foods", type: "follow_up", text: "Send price list Friday." }));

    const deleted = await call(2, "delete_note", { id: note.id });
    expect(deleted.isError).toBeFalsy();

    const missing = await call(3, "get_note", { id: note.id });
    expect(missing.isError).toBe(true);
    expect(missing.content?.[0]?.text).toContain("list_notes");
  });

  it("rejects a malformed ID with a message that says how to fix it", async () => {
    const result = await call(1, "get_note", { id: "123" });
    expect(result.isError).toBe(true);
    expect(result.content?.[0]?.text).toContain("list_notes");
  });

  it("rejects an empty note with a message that says what to write", async () => {
    const result = await call(1, "create_note", { account: "Karachi Foods", type: "call", text: "   " });
    expect(result.isError).toBe(true);
    expect(result.content?.[0]?.text).toContain("text can't be empty");
  });

  it("rejects an unknown note type and lists the valid ones", async () => {
    const result = await call(1, "create_note", { account: "Karachi Foods", type: "visit", text: "Visited." });
    expect(result.isError).toBe(true);
    expect(result.content?.[0]?.text).toContain("follow_up");
  });
});
