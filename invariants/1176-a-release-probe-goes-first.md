1176. **A release's probe goes first in the probe slots** (`a-release-probe-goes-first`).

A release's scale-drift probe (`scripts/scale-probe.mjs --release-check`) never waits behind other runs that have not
started. Right before its probe queues (or, on a rerun, while it still has legs waiting), every `scale-probe.yml` and
`scale-planted.yml` run ahead of it with no leg started is cancelled with the releaser's token:
- A run with any leg started is never touched, so no running leg is cut; its other legs keep their place.
- The state is read again right before each cancel; a run whose leg started meanwhile is left.
- A probe a newer one covers (same base, its head that newer probe's head or an earlier commit of it; the release's own
  probe counts) decides nothing and is dropped.
- Every other cancelled run still decides something (a probe of another base or off main, any planted run). It is
  started again behind the release's probe with the same inputs and ref, and the old and new run ids are printed so its
  waiter can follow. Only a cancel that went through is started again; a failed cancel leaves the run as it was.
- A rerun of the release reuses its probe and never starts a second one.

Nothing else changes: the probe slots stay two (invariant 963, ten jobs at most), and no workflow gets `actions: write`
(the cancel is the releaser's). The release waits `PROBE_WAIT_MIN`, 60 min. Read on 12-16..12-21: a probe on free slots
takes 57 min (median; p90 92), the slots were free at a random moment 62 % of the time, and about 39 % of first tries
finish inside 60 min; the rest refuse with the probe still running, and the rerun reads it.

2026-12-21: v2.10.0-beta.4's probe sat 40 min behind two others, never finished inside the release's 45-min wait, and
the beta shipped on `SKIP_DRIFT_OK`. The orchestrator: "A release's probe goes first and gets both existing slots", stay
at 10 jobs.

Guarded by `tests/release-probe-first.test.ts` (which runs are cancelled, dropped or started again, in what order; a
rerun; a failed cancel; the wait; no `actions: write`) and `tests/scale-drift-window.test.ts`.
