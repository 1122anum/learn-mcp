# Step 02 notes

**Live MCP URL:** https://learn-mcp-step-02.anum-babar-mcp.workers.dev/mcp


## What I built

A notes toolset for Stockroom's sales reps, stored in Workers KV (binding `NOTES`):
`list_notes`, `get_note`, `create_note` and `delete_note`, each with a tight input
schema, structured output plus a text summary, annotations, and recoverable errors.

See [tool-design-comparison.md](tool-design-comparison.md) for a deliberately bad
version of `delete_note` and why the good one gets called correctly more often.

## Tool-selection tests

| # | Prompt | Expected tool(s) | Claude | ChatGPT |
| --- | --- | --- | --- | --- |
| 1 | I just called Ali at Karachi Foods. He wants a price list on Friday. Please log that. | `create_note` (account Karachi Foods, type call) |pass |pass |
| 2 | What notes do we have on Karachi Foods? | `list_notes` (account filter) |pass |pass |
| 3 | Show me the full text of the latest Karachi Foods note. | `list_notes`, then `get_note` |pass |pass |
| 4 | Delete the Karachi Foods note about the price list. | `list_notes`, then `delete_note` (host asks first) |pass|pass |
| 5 | Which follow-ups are logged across all our accounts? | `list_notes` (type follow_up) |pass |pass |
