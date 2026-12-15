871. **A page batch replies once queued** (`a-page-batch-replies-once-queued`). An action the Pull requests page runs
   on PRs never waits on GitHub's writes for its reply: the page sends `follow.pr-batch` with `ack: true`, the worker
   plans it, marks every PR it runs `running` with the batch's id, replies, and runs the writes after the reply, one
   batch after another (`PrInbox.batches`). Each outcome keeps whom an add asked (`reviewers`), and the page reads again
   while any outcome runs (`prsRefetchMs`) and settles the batch, its rows and its Undo toast, from those outcomes
   (`batchResults`, `shared/pr-undo.ts`), so a slow forge or a loaded host never turns a write that happened into a row
   that says it didn't. The reply's `running` goes into the page's read at once (`queuedOutcomes`), so a read or a
   local edit without it never settles the batch; a running outcome never expires while it runs; and the worker's stop
   closes the queue (`PrInbox.close` from `stopWorker`): the PR being written finishes, and every PR that didn't start
   reads failed, "Follow-up stopped before this ran, so nothing was sent" (`STOPPED_BEFORE`), never dropped in
   silence. A PR a later batch took over settles as uncertain, with no Undo for it. An agent's `pr_batch`
   passes no `ack` and still gets the answers. 2026-12-15 (the Assistant cards renders, machine load ~30): Add reviewers
   to all 8 at ~3.5 s per PR ran past the plugin RPC timeout; every row read "Not requested: Plugin RPC timed out"
   while the worker asked them all. Guarded by `tests/pr-batch-ack.test.ts` (the reply before GitHub answers, the
   outcomes and the Undo they give, an agent's wait, a later batch, the stop, the expiry, the seeded read, and every client call passing `ack`).
