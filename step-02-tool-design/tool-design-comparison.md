# Tool design: a bad `delete_note` vs a good one

The model never reads our code. It picks a tool, and fills in its arguments,
only from what `tools/list` gives it: the name, title, description, input
schema and annotations. So those *are* the interface. This compares the bad
version in `src/bad-tools.ts` (never registered) with the real `delete_note`
in `src/tools.ts`.

## Side by side

| | Bad: `remove` | Good: `delete_note` |
| --- | --- | --- |
| Name | `remove`: remove *what*? | `delete_note`: a verb and the thing it acts on |
| Title and description | None | Says it permanently deletes one note by ID, that it can't be undone, what it returns, and to use `list_notes` to find an ID |
| Input | `x`: any string, no description | `id`: must match `note_` + 12 letters or digits, with a description and an example |
| Annotations | None, so the host must assume an unknown, destructive, open-world tool | `destructiveHint: true`, `idempotentHint: true`, `readOnlyHint: false`, `openWorldHint: false` |
| Output | `"ok"` | The deleted note as `structuredContent`, plus "Deleted note note_… for Karachi Foods." |
| Unknown ID | Throws `not found` | Tool error: "No note has the ID …, so nothing was deleted. Use list_notes to see the notes that exist." |
| Store failure | Raw error text reaches the model | Logged for us; the model is told retrying is safe |

## Why the good version gets called correctly more often

1. **The model can tell what the tool is for.** With many tools connected
   (Gmail, Drive, a shop), a bare `remove` could look like the right tool for
   "remove that item from my cart". `delete_note` with a description that says
   "account note" is only picked for notes.
2. **The model knows what to pass.** Asked to "delete the Karachi Foods note",
   it has nothing telling it that `x` must be an ID, so it may pass
   `"Karachi Foods"`. The good description and the `note_…` pattern lead it to
   call `list_notes` first and pass a real ID.
3. **Bad calls fail early and say how to recover.** The good schema rejects a
   made-up ID before the handler runs, with a message pointing to
   `list_notes`. The bad tool gets as far as KV and returns a dead-end
   `not found`, so the model guesses again or gives up.
4. **The model can confirm what happened.** "ok" doesn't say which note went.
   The good result names the note, so the model can tell the rep exactly what
   was deleted, and the ID and account are there if it needs them.
5. **The host can protect the user.** `destructiveHint: true` tells Claude and
   ChatGPT to ask before running it, and the title gives the prompt a
   readable name. With no annotations the host can only treat every call as
   risky, and the Anthropic Directory rejects tools without them.

## The rules this shows

- Name tools `verb_noun`, and say in the description what the tool does, what
  it returns and which sibling tool to use instead.
- Give every input a meaningful name, tight limits (pattern, enum, length) and
  a description with an example.
- Set `readOnlyHint` and `destructiveHint` on every tool.
- Return the IDs and details the model needs next, as `structuredContent` and
  in the text.
- Return tool errors that say what to do next, never a bare exception.
