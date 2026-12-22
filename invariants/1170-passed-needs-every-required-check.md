1170. **"All checks passed" needs every required check** (`passed-needs-every-required-check`). `wait_for_checks` says
   passed only when every required check on the head passed or was skipped. A required check that hasn't reported while
   nothing runs is never a pass: when other checks on the head were cancelled, `parsePr` (`server/github.ts`) names them
   in `cancelledChecks`, so the wait ends "cancelled", rows say "Check cancelled" and Rerun offers them, unless a newer run
   of the same workflow is on the head (a draft's run, cancelled when the PR was marked ready). With none cancelled the
   wait ends `unreported` and says what is true: "3 checks passed on <head>. Required check live hasn't reported and
   nothing is running, so GitHub still blocks the merge" (`watchVerdict`, `shared/check-watch.ts`; `missingChecks`), never
   "all checks passed" and never "not passed" when nothing failed: a check that only a label starts is missing on every
   ordinary PR. The gap between a job and the one that needs it looks the same, so `unreported` waits for
   `WATCH_SETTLE_MS` of quiet after checks were seen running on this head, `WATCH_CANCELLED_SETTLE_MS` when none were and
   `WATCH_NO_CHECKS_MS` when the head lists none. 2026-12-19: a PR's long same-runner job was cancelled on purpose, its
   required gate job was then listed only under its unexpanded name expression, cancelled, and the waiting agent was told
   "all checks passed", with the missing required check as a trailing remark. 2026-12-17: the same message came in the
   seconds between the last job and the gate that needs it. Agents merge on this message. Guarded by
   `tests/cancelled-checks.test.ts` (every mix of two required checks and an optional one)
   ([docs/wait-for-checks.md](../docs/wait-for-checks.md)).
