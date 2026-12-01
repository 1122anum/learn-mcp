import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// Tool names, descriptions and schemas are read by the model, so they are
// written as instructions to it: what the tool does and when to use it.
export function registerTools(server: McpServer): void {
  server.registerTool(
    "greet",
    {
      title: "Greet someone",
      description:
        "Return a short, friendly greeting for a person by name. Use this when the user asks to greet or say hello to someone.",
      inputSchema: z.object({
        name: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .describe("The name of the person to greet, for example \"Ayesha\"."),
      }),
      outputSchema: z.object({
        greeting: z.string(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ name }) => {
      const greeting = `Hello, ${name}! Welcome to Stockroom.`;
      return {
        content: [{ type: "text", text: greeting }],
        structuredContent: { greeting },
      };
    },
  );

  server.registerTool(
    "get_time",
    {
      title: "Get the current time",
      description:
        "Return the current date and time. Pass an IANA timezone such as \"Asia/Karachi\" or \"Europe/London\" to get local time there; without one, the time is given in UTC.",
      inputSchema: z.object({
        timezone: z
          .string()
          .trim()
          .min(1)
          .max(64)
          .optional()
          .describe("An IANA timezone name, for example \"Asia/Karachi\". Defaults to UTC."),
      }),
      outputSchema: z.object({
        timezone: z.string(),
        localTime: z.string(),
        utcIso: z.string(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ timezone }) => {
      const zone = timezone ?? "UTC";
      const now = new Date();

      let localTime: string;
      try {
        // Intl throws a RangeError for a timezone name it doesn't know.
        localTime = new Intl.DateTimeFormat("en-GB", {
          timeZone: zone,
          dateStyle: "full",
          timeStyle: "long",
        }).format(now);
      } catch {
        // A recoverable error: tell the model what went wrong so it can retry.
        return {
          content: [
            {
              type: "text",
              text: `"${zone}" is not a valid IANA timezone. Use a name like "Asia/Karachi" or "America/New_York", or leave it out for UTC.`,
            },
          ],
          isError: true,
        };
      }

      const result = { timezone: zone, localTime, utcIso: now.toISOString() };
      return {
        content: [{ type: "text", text: `It is ${localTime} (${zone}).` }],
        structuredContent: result,
      };
    },
  );
}
