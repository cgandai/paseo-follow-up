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
