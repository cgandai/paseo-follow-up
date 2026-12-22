1143. **A click draws in its own frame** (`a-click-draws-in-its-frame`). What a developer's click changes on screen is
   drawn in that click's frame: never after a request, a feed push, a poll or a refetch, and never behind a render
   that could come a frame later. A click whose result needs a large mount (Home's first row select, a phone row's
   tap) commits a cheap first frame (the row's highlight and the pane's bare surface, never a header of its own that could shift when the real one lands) and mounts the rest right after through
   `InItsFrame` (`client/in-its-frame.tsx`, React's deferred value, keyed by what was picked). 2026-12-21, the
   click-timing audit (task ead72c6f, `--only snappy`): the first select drew nothing for about 165 ms, a phone tap for
   190 to 250 ms; after, 27 to 61 ms. Later PRs of the same audit bring writes under it (optimistic or pending before the
   request). Guarded by `tests/a-click-draws-in-its-frame.test.ts` (the first frame commits before the whole renders;
   Home's detail pane mounts only through `InItsFrame`).
   F6 of the same audit: Home → Pull requests drew its rows only after the page's read (203 ms at 0 ms RTT, 452 ms at
   300 ms). The page's last read is kept through the last-known seam (`client/prs-kept.ts`: only what the rows and
   header draw, per host with several) and drawn in the first frame while the read runs, with its age on the "Updated
   … ago" line. A kept copy never acts (invariant 489): every row, batch and section action is refused with a
   hint until the server's read lands; a PR opened from it opens at once, and its read mark is sent when that read
   lands. The pane's own writes (a review, a thread, Add to repairs) are not the
   list's: the server checks each against the PR as it is now, so they run at once. The kept list stays up until a
   read that finished: a worker still on its first read never replaces it. Only a list that was read is kept: never a starting worker's, nor an empty one beside an error or a limit. Guarded by `tests/prs-last-known.test.ts`.
