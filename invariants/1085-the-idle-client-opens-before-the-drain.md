1085. **The idle client opens before the drain** (`the-idle-client-opens-before-the-drain`).

`scale-check`'s idle window reads a worker whose client is already open, as a user's app is. The client (the
workspaces feed on Paseo 0.16+, or `follow.list` polled every 15 s on 0.15) opens before the drain (`openIdleClient`),
after the burst cycles when there are any (their app reads already list), and the drain polls it, so the first full list
and what it fills are answered before the window starts. The feed is judged on the window's answers only
(`idleWindowEvents`, `idleFeedVerdict`); "never answered" asks whether the client got a full answer at all, before
the window or in it (`answered`), since the first one now comes before it. Opened at the window's start, the first list filled the worker's list cache inside the window
(2026-12-19, heap snapshots of a local idle-600 run: `ListCache` empty at the start, 5.3 MB 500 s later, live heap
+8.6 MB, heapTotal 86 -> 105 MB) and the idle median read wherever that climb had got to: an A/A probe of two
byte-identical workers read +4, +3, -10, +12 MB, following the window's wait, not the tree. Guarded by
`tests/scale-budget.test.ts`.
