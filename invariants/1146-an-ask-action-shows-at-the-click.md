1146. **An ask action shows at the click** (`an-ask-action-shows-at-the-click`). Every action on a Needs-you row or
   question card (Done, an option, Send answers including a partial Send, Not needed, the x) changes the row on every
   surface in the frame of the click, before any request or read: a question's answer through `pending-answers`
   (invariant 138), a workspace item or a task's asks through `pending-removals` (invariant 202), an agent's ask through
   the inbox store (`holdAnswered` for Done, an answer and a reply; `dismiss`'s patch for the x). A refused call puts the
   row back as it was and says why; Undo puts it back too. Nothing waits on an Undo window, an RPC or a refresh to leave
   Needs you. 2026-12-21, the developer: "When clicking on "Done" in the slack card just now, it took some seconds for
   the card to disappear in needs you, make this omptimistic too" / "I want follow-up to feel snappy, not stuck" (Done
   took 13.7 s to leave the count; 20 ms after). Guarded by `tests/ask-action-at-click.test.ts` and
   `scripts/screenshots.mjs --only needs-you-timing` (click to gone for Done, an option, a partial Send and the x).
