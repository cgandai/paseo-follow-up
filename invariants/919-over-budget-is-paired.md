919. **A PR over a scale budget is judged once on its own runner** (`over-budget-is-paired`).
   In PR CI, a `test:scale` idle or peak reading over its budget doesn't fail verify by itself: scale-check writes the
   leg to `SCALE_PAIRED_FALLBACK`, and the next step (`scripts/scale-paired.mjs`) builds the base on the same
   runner (`pairedBase`: a PR's merge ref's first parent; a push to main or `release/**`, a one-parent squash or
   cherry-pick, the branch's tip before the push, a new release branch's stable tag, or `HEAD^`; never the commit
   itself: a base equal to the head fails the round with a line saying why) and reads base, head, base, head, all fresh (verify's own reading started the round for reading high, so it never enters the mean): `PAIRS` pairs, one round, no retries, only the leg that was
   over. It fails when the mean head − base step is over `PAIRED_IDLE_LIMIT_MB` / `PAIRED_PEAK_LIMIT_MB` (3 same-runner
   SDs, `tests/fixtures/ci-capped-runs.txt`) or when too few pairs could be read. Pairs that disagree read more
   (`pairs-that-disagree-read-more`): when the first two differ by more than `PAIR_SPLIT_*_MB` (3 SDs of a difference
   of two same-runner pair differences, 2 × `CI_SAME_RUNNER_*_SD_MB` each), the same round reads two more pairs, up to
   `SPLIT_PAIRS` (4), and fails when their median or their mean is over the limit: one wild read never decides, the
   pairs never have to agree, and a step on only half the runs still fails. 2026-12-17, #965 job 154155207775: peak
   pairs +11 and +0 (its two base reads 236 and 243 on one runner) failed the PR at a mean of +5.5 against 4.3. The check says in plain words the
   budget, the reading and, after the round, the step in MB (`budgetLine`, `pairedLine`). Local runs and the publish
   gate keep the plain budget. A creep under the paired limit, PR after PR, is scale-drift's: main is judged against
   the absolute `CI_IDLE_P50_MB` and `CI_PEAK_P50_MB`, never a base. 2026-12-16, the orchestrator: "(1) one paired
   round only, no retry loops, and only the over-budget leg runs it; (2) the check output says in plain words the
   budget, the measured value and, on fallback, the paired step in MB". Guarded by `tests/scale-paired.test.ts`
   (runner noise passes, planted steps fail, too few pairs fail, a split pair reads more and is judged by the median,
   a consistent or intermittent step still fails, plain-words lines, creep turns drift red, CI wiring).
