362. **A command for the developer is one press from the clipboard** (`a-code-block-copies`). Every fenced code
   block RichText lays out (a card's context, a reply, a Needs-you row, the Chat section) has a Copy button that copies
   the whole block, a clamped one too (`CopyCode`, `client/rich-text.tsx`); a `plain` line has none. An agent puts a
   command the developer runs in `needs_you`'s `context` as a ```` ```sh ```` block (the tool's text says so), so the
   card shows it copyable without a field of its own and without reading the agent's reply. The sync reminder stays:
   the workspace text asks for `sync_workspace` before the final reply, so the hold rarely
   continues a turn after its reply, and the reply Follow-up records is never the bookkeeping one (`finishedReply`).
   2026-12-10, an outside contributor: commands in agents' replies had to be selected by hand. Guarded by
   `tests/copyable-commands.test.ts`, `tests/markdown.test.ts` and `tests/follow-up-text.test.ts`.
