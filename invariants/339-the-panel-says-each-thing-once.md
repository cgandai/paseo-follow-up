339. **The panel says each thing once** (`the-panel-says-each-thing-once`). What's moving (`whatsMoving`,
   `shared/overseer-panel.ts`) lists workspaces running now with their now-line (at most `MOVING_MAX`, then "+N more"),
   then those finished since the start of today in the developer's zone (at most `FINISHED_MAX`), and never a workspace
   with a Needs-you row (Needs you is the list beside it, and the message's Catch up covers it), nor one that Your main
   tasks or an action item already names; another row of the same workspace counts as that workspace. Nothing to list:
   the section isn't drawn. The title shown twice on desktop (the selected row beside the message's headline) is kept:
   the panel also opens on its own, where the headline is the only title. A finished
   workspace's line is the word and time once, then the agent's own words from the row's `doneNote` field, never cut
   out of the row's display text (2026-12-22: the row's word became "Finished" and the panel read "Finished 11:25 ·
   Finished · …"). Guarded by `tests/overseer-panel.test.ts`.
