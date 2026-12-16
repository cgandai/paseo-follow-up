900. **A list carries live work** (`a-list-carries-live-work`). `follow.list` and the workspaces feed carry each
   workspace's live work in full, the settled items a list surface still reads, and only counts of the rest
   (`shared/lite-list.ts` `liteHistory`): a live PR's ancestors and the last PR in stack order, a settled PR a live item
   names, a merged PR whose deploy is pending or partial, a settled PR with no complete read, an uncertain PR action, a
   blocked batch nobody moved on from, a live task's question, a done task whose sent reply isn't recorded, in-progress
   messages that may still hold their tasks, and the newest completed messages behind the workspace view's done
   repairs. Settled PRs go out in a link form (`settledPrs`) that search, "#N" links, the chip's "+N" and the view's
   first frame read. Every rule is time-independent. Every list surface (Home's model, search, the PR chip, the status,
   the Done gate, the live line, the row badges, Needs you, "#N" links) and the workspace view's first frame
   (invariant 180) draw the same from the lite list as from the whole one; settled history is one read away
   (`follow.get`, `follow.activity`, `follow.log` for the Activity page, per host). An older client drops the two
   fields and still draws every row; a newer client reads an older worker's whole list as before. 2026-12-16, the
   mobile readout: follow.list was ~3 MB on the live store and 82% of it was settled history the lists never drew;
   now ~1.3 MB. Guarded by `tests/list-lite.test.ts`, `tests/list-lite-client.test.ts` and the status invariant
   `a-list-carries-live-work`.
