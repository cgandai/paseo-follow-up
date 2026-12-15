874. **The waiting line holds its place** (`the-waiting-line-holds-its-place`). When the workspace tracking a PR waits on
   the developer (its Needs-you item), the PR pane's waiting line and Open workspace join the head's actions row. Home
   knows that before the PR's own read (`waitingForPr`, `shared/home.ts`: the Needs-you item whose PR is this one), so
   a PR opened before its read (`LinkedPane`) draws the head skeleton with that slot already in it, with the real
   row's flex (it grows from a 260 px basis and wraps), and nothing below the head moves when the PR's text lands.
   2026-12-15: with no slot the line wrapped in as the text landed and moved the pane by a layout shift of 0.145; the
   page should feel instant, so the shift stays under 0.1. Guarded by `tests/prs-waiting-slot.test.ts`, measured by
   `scripts/screenshots.mjs --only prs-load` (invariant 807).
