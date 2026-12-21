1148. **Finished is one function** (`finished-is-one-function`). Whether a followed workspace's work is over is
   `finished(w)` (`shared/finish.ts`) and nothing else: every PR merged or closed, no agent at work (no turn, no
   background work, no hold), nothing armed or unanswered (no open task, no repair queued, sent or stuck, no PR action
   in flight, no open question) and the worker's git read safe. Home's "Finished" mark and its Ready to archive filter,
   Archive N's count, the sidebar word, Needs you's Ready to finish (a finished workspace never shows it; Ask to finish
   stays in the row menu) and the agent tools `finish_status` and `archive_finished` all read it; a declared Done is
   ready to archive too, and both read "Finished". The worker builds the same Home model for the tools. 2026-12-21,
   the developer: workspaces whose PRs had all merged sat in Ready to finish and Quiet for weeks ("not stacking
   forever"). Finished never archives anything by itself: only Archive N or a confirmed `archive_finished` does. Guarded by `tests/finish.test.ts` and the `finished-is-one-function` status invariant.
