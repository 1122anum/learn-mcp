// The notes live in Workers KV, never in the Worker's memory. Cloudflare runs
// many copies of this Worker and can start or stop them at any time, so a note
// kept in a variable would be invisible to the copy that answers the next call,
// and lost when its copy shuts down. Every copy reads the same KV namespace.
//
// KV is eventually consistent: a change can take up to a minute to reach other
// regions. That is fine for notes; business data moves to Postgres in step 5.

export const NOTE_TYPES = ["call", "meeting", "email", "follow_up", "other"] as const;
export type NoteType = (typeof NOTE_TYPES)[number];

// IDs look like "note_k3x9a7b2m4qd". A fixed format lets the input schema
// reject a made-up or mistyped ID before it reaches KV.
export const NOTE_ID_PATTERN = /^note_[a-z0-9]{12}$/;

// Plain `type`s, not interfaces: TypeScript lets a type alias be used where
// structuredContent expects { [key: string]: unknown }, but not an interface.
export type Note = {
  id: string;
  account: string;
  type: NoteType;
  text: string;
  createdAt: string; // ISO 8601, UTC
};

// A short version of a note, used by list_notes so a long list stays small.
export type NoteSummary = {
  id: string;
  account: string;
  type: NoteType;
  createdAt: string;
  preview: string;
};

// KV stores this beside each key (max 1,024 bytes), so list_notes can show
// summaries from a single list() call without reading every note.
type NoteMetadata = Omit<NoteSummary, "id">;

const KEY_PREFIX = "note:";
const PREVIEW_LENGTH = 80;
// KV returns at most 1,000 keys per list() call. Plenty for a notes demo.
const LIST_PAGE_SIZE = 1000;

const keyFor = (id: string): string => `${KEY_PREFIX}${id}`;

function newNoteId(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return "note_" + Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

function previewOf(text: string): string {
  return text.length <= PREVIEW_LENGTH ? text : `${text.slice(0, PREVIEW_LENGTH - 1)}…`;
}

export async function createNote(
  kv: KVNamespace,
  input: { account: string; type: NoteType; text: string },
): Promise<Note> {
  const note: Note = { id: newNoteId(), ...input, createdAt: new Date().toISOString() };
  const metadata: NoteMetadata = {
    account: note.account,
    type: note.type,
    createdAt: note.createdAt,
    preview: previewOf(note.text),
  };
  await kv.put(keyFor(note.id), JSON.stringify(note), { metadata });
  return note;
}

export async function getNote(kv: KVNamespace, id: string): Promise<Note | null> {
  return kv.get<Note>(keyFor(id), "json");
}

// Returns the deleted note, or null if there was no note with that ID.
export async function deleteNote(kv: KVNamespace, id: string): Promise<Note | null> {
  const note = await getNote(kv, id);
  if (!note) return null;
  await kv.delete(keyFor(id));
  return note;
}

export async function listNotes(
  kv: KVNamespace,
  filter: { account?: string; type?: NoteType; limit: number },
): Promise<{ notes: NoteSummary[]; matched: number; scanComplete: boolean }> {
  const page = await kv.list<NoteMetadata>({ prefix: KEY_PREFIX, limit: LIST_PAGE_SIZE });
  const account = filter.account?.toLowerCase();

  const matches = page.keys
    // Skip any key without metadata (none should exist, but KV doesn't promise it).
    .flatMap((key) => (key.metadata ? [{ id: key.name.slice(KEY_PREFIX.length), ...key.metadata }] : []))
    .filter((note) => !account || note.account.toLowerCase().includes(account))
    .filter((note) => !filter.type || note.type === filter.type)
    // Newest first. ISO dates sort correctly as strings.
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    notes: matches.slice(0, filter.limit),
    matched: matches.length,
    scanComplete: page.list_complete,
  };
}
