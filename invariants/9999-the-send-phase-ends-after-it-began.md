9999. **The send phase ends only after it began** (`the-send-phase-ends-after-it-began`). `scale-check`'s send phase, on a
   seed whose agents are sent messages (`--realistic`, `--live-sized`), counts quiet polls only once it has seen a message
   (`settleState`'s `awaitOpen`, `scripts/scale-budget.mjs`); a worker that never prepares one fails at the bound and says
   so. "Nothing open" before the first message is a worker that hasn't started, not one that finished. 2026-12-19: two
   workers on a busy machine did nothing for 437 s, the phase "settled" after 60 s with 0 sends, and three sends with
   their reads landed in the 10-minute idle phase: 2.8 and 3 daemon requests a minute against the budget of 2, where 24
   other runs with the same flags read 0.9 to 1. An idle worker's 10 minutes are one directory backstop re-read (6
   requests), two plugin-list reads and one project-list read. Guarded by `tests/scale-budget.test.ts`.
