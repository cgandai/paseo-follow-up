1099. **The live-sized scale check enforces its memory** (`live-scale-enforces-its-memory`).

`test:scale:live` (scale-live.yml: main after every merge, and a PR once it carries `ready-to-merge`) fails when the
worker's idle median or its cold-start peak is over the live path's own budgets, `LIVE_IDLE_BUDGET_MB` and
`LIVE_PEAK_BUDGET_MB` (`scripts/scale-budget.mjs`, passed as `--idle-rss-budget live --rss-budget live`). They are
derived from main's own scale-live readings (`tests/fixtures/ci-live-readings.txt`): the median plus two spreads above
it, held so that no reading of main's fails its gate, with `LIVE_FLAKE_MARGIN_MB` (5) to spare over the highest
(scale-live is required on every train PR, so a reading at main's edge would stall the train). Busy growth, CPU, idle requests and the drain bound stay
reported (`--report-only-budgets`) until each is derived for the live path; `--budgets-report-only` (every budget)
is only for the paired round's own reads.

Why: until 2026-12-20 the live path judged idle against 240 MB and peak against 300 MB, typed-in numbers from before
the live-sized seed, with `--budgets-report-only`. Every main run printed "over" (idle ~268, peak ~355) and stayed
green, so the path users run, uncapped, had no memory gate at all. A check that passes while it reports over is no
check.

What it catches, and what it leaves: one uncapped run can't see a +10 MB step (V8's young generation moves the reading
as far), so the live gate catches the large live-only steps (2026-11-13: +90 MB under agent turns) — +30 MB idle in
86 % of runs, +50 MB idle every run and peak 99 %. A +10 MB step is `test:scale`'s: capped, judged on five cold starts, in
every PR's verify on the same code, with main's scale-drift on its level (Tom Q336, 12-19: a planted +10 MB must
still fail).

Guarded by `tests/scale-budget.test.ts` ("scale gate: …", "scale live: …") and `tests/scale-paired.test.ts`.
