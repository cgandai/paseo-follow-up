1031. **A PR pays only for its own client bytes** (`a-pr-pays-only-for-its-own-bytes`). On a PR run,
   `tests/client-bundle-size.test.ts` builds the compiled client twice on the same runner, the merge ref and its first
   parent (the base as it is now, built from that commit's own `scripts/build-client.mjs`), and fails only when the PR
   grows it more than `GROWTH_ALLOWANCE` (`scripts/client-size.mjs`) plus what the reason files the PR itself adds
   under `tests/client-growth/` cover (`raw:` and `gzip:` lines and a sentence of why; one file per PR, so no two PRs
   edit the same line, and a merged file never covers a later PR). Main's cap, `CLIENT_BUDGET`, is judged on a push to
   main or `release/**`, at publish, and on a PR's merged tree (below): one PR raises it to main + `CAP_HEADROOM`, never
   to a cap with no headroom. 2026-12-17: the check was one absolute cap every
   PR measured against a moving main; two PRs that grew the client little each failed by about 1 KB once others merged,
   and the cap line was edited by many open PRs at once ("a PR should fail only for its own growth"). Guarded by
   `tests/client-bundle-size.test.ts` (two PRs that each fit their own growth pass in either order where the old cap
   failed the second; growth past the allowance fails with the reason file to add).
   2026-12-20: **a PR whose merged tree is over main's cap fails**, though its growth fits. The merge ref (the head CI
   measures) is judged against the `CLIENT_BUDGET` it carries: main's, or the PR's own when it changes it (`capAt` reads
   the base's cap to tell which), and a cap a PR raises may sit at most `CAP_HEADROOM` over main. The message says what
   to do: trim the change, or one PR raises the cap to main + `CAP_HEADROOM`; when main itself is already over, that
   trimming alone won't pass. Invariant 1068's broken base is unchanged (judged by the cap alone). A release runs the
   same check (`npm run check:client-cap`, `scripts/check-client-cap.mjs`) on the exact commit it will tag,
   before it tags or pushes, and stops without tagging when it fails. A merge-train PR passed on growth alone (the cap
   was only a note on a PR), main went over the gzip cap (758,653 against 755,356), and the v2.10.0-beta.0 publish
   failed after its tag was pushed, burning the tag. Guarded by `tests/client-bundle-size.test.ts` (written first: a
   merged tree over the cap fails where the old rule passed it; a PR that raises the cap passes against its own cap, and
   past main + `CAP_HEADROOM` fails; two PRs inside their growth and the cap pass in either order).
