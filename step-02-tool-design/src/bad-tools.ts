// A deliberately BADLY designed version of delete_note, for comparison only.
// It is never registered: index.ts and server.ts don't import this file, so
// the deployed server only offers the good tools in tools.ts. See
// tool-design-comparison.md for what is wrong with it and why it matters.

import { env } from "cloudflare:workers";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export function registerBadTools(server: McpServer): void {
  server.registerTool(
    // Vague name: "remove" what? A note, a cart item, a user?
    "remove",
    {
      // No title and no description: the model only has the name to go on.
      // Loose schema: any string, with a meaningless name and no .describe().
      inputSchema: z.object({ x: z.string() }),
      // No annotations, so hosts must assume the worst.
      // No outputSchema, so clients get no typed result.
    },
    async ({ x }) => {
      const raw = await env.NOTES.get(`note:${x}`);
      // Throws instead of returning a tool error. The model sees only
      // "not found", with no hint about what to try next.
      if (!raw) throw new Error("not found");
      await env.NOTES.delete(`note:${x}`);
      // "ok" doesn't say which note was deleted.
      return { content: [{ type: "text", text: "ok" }] };
    },
  );
}
