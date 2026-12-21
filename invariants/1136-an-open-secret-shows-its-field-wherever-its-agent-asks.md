1136. **An open secret shows its field wherever its agent asks** (`an-open-secret-shows-its-field-wherever-its-agent-asks`).
   An open `request_secrets` row (masked field and Write) shows on every surface that shows its agent's ask: the
   sidebar and panel, Home, the pill above the composer, the phone and the agent's chat. There is one renderer for a
   workspace's Needs you: the chat's open ask is the panel's `NeedsYouBlock` with the brief's card drawn bare inside
   (`ChatAsk`, client/brief.tsx), never a narrower copy of its own. A contributor's chat shows only its own items; a
   past card in the history keeps its small card.
   - A `needs_you` action whose ask names an open secret folds into that secret's row (`needsYouBlock`): one item,
     counted once, with the field; never a plain action card about a secret without the field beside it.
   - `request_secrets`' description and reply tell the agent the row is the ask, and to end a turn that waits on it
     with `needs_you kind=action ask="Write <NAME>"`, which is the ask that folds.
   - The value still goes only to its file (invariant 930): the chat draws the same field, through the same press.
   2026-12-21, the developer, after an agent's secret ask showed in the sidebar but its chat card had no field: "it
   shows like that in the sidebar, it just doesn't show correctly in the chat card. fix it", and "why does the card in
   the chat itself is different from the one on the side anyway?". Guarded by `tests/chat-secret-row.test.ts`.
