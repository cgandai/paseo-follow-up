1185. **A PR run takes the least busy runner slot** (`pr-runs-take-the-least-busy-slot`).

Every PR run of ci.yml and scale-live.yml that holds a PR runner slot (follow-up-leaves-runner-headroom, invariant 963)
first runs a seconds-long `slot` job (`pr slot`, `scripts/pr-slot.mjs`) in the shared short slot:
- It picks the slot with the fewest running and queued slot jobs of both workflows. A tie goes to the run number's last
  digit, the old pick.
- Its pick is recorded as a step named `slot <x>`, which every later pick reads back. A run with no slot job (an older
  workflow, as a stale merge ref runs) counts at its digit, and so does one whose slot job ended without a record. A run
  whose slot job hasn't run yet picks after this one, and a finished or cancelled run counts for nothing.
- Picks never race. They run one at a time in the short slot, and each holds its job open until its own `slot <x>`
  step shows in the API, so the next pick, which starts only after it, counts it.
- A pick never costs a run anything. It only reads (`actions: read`, `contents: read`) and never cancels, reruns or
  starts a run. A failed read falls back to the digit; a slot job that fails, times out (2 min) or is skipped leaves
  the slot-holding job on the digit's slot (`needs.slot.outputs.slot || <digit>`).
- Every job after the slot job says `!cancelled()` in its own `if`: the tests and live jobs, the same-runner round, and
  main's scale-drift and scale-drift-probe. Their meaning is unchanged. GitHub's implied `success()` reads every job
  before a job, so without this a failed or skipped pick would skip them. The required `verify` needs only the tests
  and the round, so its result is the same whatever the slot job did.
- A Scale live run that skips its live job (no ready-to-merge) skips its slot job too.

2026-12-22, from the CI coordinator: by the digit alone, slot b held one run with four queued behind it (a merge-train
run among them) while a, c and d sat idle. Over the 46 h before, 48 % of slot jobs waited behind their own slot while
another slot was idle. A replay on the same arrivals put the mean slot wait at about 15 min, against 25 by the digit (an
expectation, not a promise). The coordinator's terms: "fewest running+queued, no duration estimates", "The pick must
have finished being visible (the 'slot <x>' step) before the next picker reads", "'verify' is a required check: prove
its result is the same when the slot job fails", "Never cancels or restarts anything".

Guarded by `tests/pr-slot.test.ts` (the pick, what each run counts for, the fallback, the record's wait, the workflows'
permissions, slot, timeout and conditions), `tests/runner-headroom.test.ts` and `tests/scale-live-ready.test.ts`.
