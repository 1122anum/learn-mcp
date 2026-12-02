import { env } from "cloudflare:workers";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  NOTE_ID_PATTERN,
  NOTE_TYPES,
  createNote,
  deleteNote,
  getNote,
  listNotes,
  type Note,
  type NoteSummary,
} from "./notes-store";

// createMcpHandler doesn't pass env to the server factory, so the tools read
// bindings from "cloudflare:workers". It is the same env fetch() receives.

// ---------------------------------------------------------------------------
// Input fields. Names, descriptions and limits are read by the model, so they
// say what a valid value looks like.
//
// When input breaks a rule, the SDK rejects the call before our handler runs
// and returns these messages to the model as a tool error (isError: true).
// Zod's default messages ("Too small: expected string to have >=1
// characters") say what failed; ours also say how to fix it.

const noteId = z
  .string()
  .trim()
  .regex(
    NOTE_ID_PATTERN,
    'Not a valid note ID. IDs look like "note_k3x9a7b2m4qd" (note_ then 12 lowercase letters or digits). Use list_notes to find the right ID.',
  )
  .describe('The note\'s ID, as returned by create_note or list_notes, for example "note_k3x9a7b2m4qd".');

const noteType = z
  .enum(NOTE_TYPES, { error: `type must be one of: ${NOTE_TYPES.join(", ")}. Use "other" if none fits.` })
  .describe('What the note records: a call, meeting, email or follow_up. Use "other" if none fits.');

const accountName = z
  .string()
  .trim()
  .min(1, 'account can\'t be empty. Give the customer account\'s name, for example "Karachi Foods".')
  .max(100, "account must be 100 characters or fewer. Give just the account's name.");

// ---------------------------------------------------------------------------
// Errors. A tool error is a normal result with isError: true, so the model
// reads it and can recover. Every message says what to do next.

function toolError(text: string) {
  return { content: [{ type: "text" as const, text }], isError: true };
}

// KV can fail (a network problem, or the account's daily limit reached). If a
// handler threw, the SDK would pass the raw error message to the model: no
// next step, and internal details it shouldn't see. So each handler catches
// the failure, logs the details for you (Workers Logs), and tells the model
// only what it can act on.
function storeError(tool: string, error: unknown, advice: string) {
  console.error(JSON.stringify({ tool, error: error instanceof Error ? error.message : String(error) }));
  return toolError(`The notes store didn't respond. ${advice}`);
}

// ---------------------------------------------------------------------------
// Output shapes. Each tool declares one as its outputSchema and returns a
// matching structuredContent, so clients and widgets get typed data. The SDK
// checks every successful result against it (error results are not checked).

const noteOutput = z.object({
  id: z.string(),
  account: z.string(),
  type: z.enum(NOTE_TYPES),
  text: z.string(),
  createdAt: z.string().describe("When the note was created, ISO 8601 in UTC."),
});

const noteSummaryOutput = noteOutput.omit({ text: true }).extend({
  preview: z.string().describe("The start of the note's text."),
});

// ---------------------------------------------------------------------------
// Text summaries. Not every client passes structuredContent to the model, so
// the text must carry what the model needs next, above all the note IDs.

const day = (iso: string): string => iso.slice(0, 10);

function summaryLine(note: NoteSummary): string {
  return `- ${note.id} · ${note.account} · ${note.type} · ${day(note.createdAt)}: ${note.preview}`;
}

function describeNote(note: Note): string {
  return `${note.id} · ${note.account} · ${note.type} · ${day(note.createdAt)}\n${note.text}`;
}


// ---------------------------------------------------------------------------
// Annotations are hints for the host, not security: they let it auto-approve
// reads and ask before deleting. Every tool sets readOnlyHint and
// destructiveHint explicitly, because a missing hint means "assume the worst".
// openWorldHint is false: the tools only touch this server's own KV store.

export function registerTools(server: McpServer): void {
  server.registerTool(
    "list_notes",
    {
      title: "List account notes",
      description:
        "List sales reps' notes about customer accounts, newest first. Returns each note's ID, account, type, date and a short preview, not the full text: use get_note with an ID to read a whole note. Optionally filter by account name (partial, case-insensitive) and by note type. Notes created or deleted in the last minute may not show up yet.",
      inputSchema: z.object({
        account: accountName
          .optional()
          .describe('Only notes whose account name contains this text, for example "Karachi". Leave out for all accounts.'),
        type: noteType.optional().describe("Only notes of this type. Leave out for all types."),
        limit: z
          .number()
          .int("limit must be a whole number from 1 to 50.")
          .min(1, "limit must be at least 1.")
          .max(50, "limit can be at most 50. To find older notes, narrow the account or type filter instead.")
          .default(20)
          .describe("The most notes to return, from 1 to 50. Defaults to 20."),
      }),
      outputSchema: z.object({
        notes: z.array(noteSummaryOutput),
        matched: z.number().int().describe("How many notes matched the filters, which may be more than were returned."),
        scanComplete: z
          .boolean()
          .describe("False if the store held more notes than one scan reads (1,000), so some may be missing."),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ account, type, limit }) => {
      let result: Awaited<ReturnType<typeof listNotes>>;
      try {
        result = await listNotes(env.NOTES, { account, type, limit });
      } catch (error) {
        return storeError("list_notes", error, "Try again in a moment.");
      }

      const filters = [account && `account contains "${account}"`, type && `type ${type}`].filter(Boolean).join(", ");
      const scope = filters ? ` where ${filters}` : "";
      let text =
        result.matched === 0
          ? `No notes found${scope}.`
          : `${result.matched} note(s) found${scope}; showing ${result.notes.length}, newest first:\n` +
            result.notes.map(summaryLine).join("\n");
      if (result.matched > result.notes.length) text += `\nRaise limit or narrow the filters to see more.`;
      if (!result.scanComplete) text += `\nOnly the first 1,000 stored notes were searched.`;

      return { content: [{ type: "text", text }], structuredContent: result };
    },
  );

  server.registerTool(
    "get_note",
    {
      title: "Read an account note",
      description:
        "Read one account note in full by its ID, including the complete text. If you only know the account name, use list_notes to find the note's ID first.",
      inputSchema: z.object({ id: noteId }),
      outputSchema: noteOutput,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      let note: Note | null;
      try {
        note = await getNote(env.NOTES, id);
      } catch (error) {
        return storeError("get_note", error, "Try again in a moment.");
      }
      if (!note) {
        return toolError(
          `No note has the ID "${id}". It may have been deleted, or a new note may not have reached this region yet (up to a minute). Use list_notes to see the notes that exist.`,
        );
      }
      return { content: [{ type: "text", text: describeNote(note) }], structuredContent: note };
    },
  );

  server.registerTool(
    "create_note",
    {
      title: "Create an account note",
      description:
        "Save a new note about a customer account, such as a call, meeting, email or follow-up (for example: called Ali at Karachi Foods, wants a price list on Friday). Each call saves a separate note and returns it with its new ID. Notes can't be edited: to change one, delete it and create a new one.",
      inputSchema: z.object({
        account: accountName.describe('The customer account the note is about, for example "Karachi Foods".'),
        type: noteType,
        text: z
          .string()
          .trim()
          .min(1, 'text can\'t be empty. Write what happened, for example "Called Ali, wants a price list on Friday."')
          .max(2000, "text must be 2,000 characters or fewer. Shorten it, or save it as several notes.")
          .describe('The note in plain sentences, up to 2,000 characters, for example "Called Ali, wants a price list on Friday."'),
      }),
      outputSchema: noteOutput,
      // Writes, but only adds: nothing existing is changed. Not idempotent,
      // because calling it twice saves two notes.
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ account, type, text }) => {
      let note: Note;
      try {
        note = await createNote(env.NOTES, { account, type, text });
      } catch (error) {
        // The write may or may not have landed, and a blind retry could save
        // the note twice, so the model is told to check first.
        return storeError(
          "create_note",
          error,
          "The note may not have been saved. Check with list_notes for this account before trying again, so it isn't saved twice.",
        );
      }
      return {
        content: [{ type: "text", text: `Saved note ${note.id} for ${note.account} (${note.type}).` }],
        structuredContent: note,
      };
    },
  );

  server.registerTool(
    "delete_note",
    {
      title: "Delete an account note",
      description:
        "Permanently delete one account note by its ID. This can't be undone. Returns the note that was deleted. To find a note's ID, use list_notes.",
      inputSchema: z.object({ id: noteId }),
      outputSchema: noteOutput.describe("The note that was deleted."),
      // Destructive: hosts should ask the user first. Idempotent: deleting the
      // same ID again changes nothing more (it just reports the note missing).
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      let note: Note | null;
      try {
        note = await deleteNote(env.NOTES, id);
      } catch (error) {
        // Deleting is idempotent, so a retry is safe.
        return storeError("delete_note", error, "The note may not have been deleted. It is safe to try again.");
      }
      if (!note) {
        return toolError(`No note has the ID "${id}", so nothing was deleted. Use list_notes to see the notes that exist.`);
      }
      return {
        content: [{ type: "text", text: `Deleted note ${note.id} for ${note.account}.` }],
        structuredContent: note,
      };
    },
  );
}
