961. **A full read never bursts** (`a-full-read-never-bursts`). Full PR reads on one account spend at most
   `FULL_READ_SHARE` (5 %) of its limit in any `FULL_READ_WINDOW_MS` (5 minutes), whatever asked for them: the timer, the
   safety read (`SAFETY_READ_MS`, unchanged), a Refresh, opening a workspace (which sends a Refresh, invariant 150), Done.
   Within that room, hot, watched and never-read PRs go first, then open ones, then merged and closed ones; the rest keep
   their last answer without an error, and the ones asked for fresh stay owed (`Github.owed`, up to `OWED_MAX_MS`) and are
   read on the next ticks as if fresh, so a Refresh still reads every PR it asked for (invariant 60), only spread out.
   The cost per PR comes from each answer's `rateLimit.cost`. 2026-12-16 live: opening one workspace that tracked hundreds
   of PRs, most of them merged, read all of them in full at once, close to half a counter in two minutes, several times a
   day, and one of GitHub's counters for the account ran out; asked for as "one trigger must not spend more than a set
   share of a counter in a short window ... every full read is spread or capped by the budget manager, whichever path
   starts it, and the safety read stays." Guarded by `tests/full-read-burst.test.ts`.
