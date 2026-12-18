1068. **A PR whose base doesn't build is judged by main's cap alone** (`a-base-that-does-not-build-is-judged-by-the-cap`).
   The client-size check (invariant 1031) compares a PR's compiled client with its base's. When the base's client
   doesn't build (a broken main that the PR repairs), there is no size to grow from: the check skips the growth
   comparison, prints "The base does not build; judged by the absolute cap" with the build's first error line, and
   judges the head against `CLIENT_BUDGET` alone (`baseSizeAt` and `judgeClientSize` in `scripts/client-size.mjs`). Only
   the base's build failure is caught. The head must still build, and a head over the cap still fails. A base that
   builds keeps the growth rule. 2026-12-18: main 7167c402's client didn't build (an Issue triage text file vs the
   note stripper, invariant 1027), and the hotfix couldn't pass the size check because its base was that main.
   Guarded by `tests/client-bundle-size.test.ts` (written first: an unbuildable base with a head under the cap passes,
   with a head over the cap fails, a buildable base keeps the growth rule).
   The same-runner memory round (`scripts/scale-paired.mjs`, invariant over-budget-is-paired) follows the same rule:
   it builds the base's client first (`clientBuildError`), and when that build fails it reads the head alone,
   `SPLIT_PAIRS` times, judges each leg by the median of those reads against the same absolute budget
   (`headOnlyVerdict`), and prints one line saying the base didn't build and what the head was judged on
   (`baseBrokenLine`). Only the base's client build is caught; a failed checkout, install or read still fails the
   round, and a head whose median is over the budget, that gives no reading, or whose read exits nonzero still fails. 2026-12-18: the hotfix's
   round read 0 of 2 pairs against that main, so its own over-budget idle reading stood though its median was within.
   Guarded by `tests/scale-paired-base-broken.test.ts` (written first).
