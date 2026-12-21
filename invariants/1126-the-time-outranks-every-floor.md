1126. **The time outranks every floor** (`the-time-outranks-every-floor`). A desktop Home row's floors (the title's,
   the line's, the running mark's, the rail's "+N" and a red chip's hold) are sized to text, so they follow Paseo's
   Interface size (invariant 479), and every one of them gives way before the time does (invariant 34), at every
   size. They give way in one order, each floor as CSS against what outranks it (`shared/home.ts`):
   the line first and then the running mark down to its spinner (against `rowReserve`); then the title down to a
   readable floor (`titleReadable`: its first word, 4 to 8 characters, and the ellipsis); then the kind word
   (Permission, Decision, Review…) down to about three characters with an ellipsis (`wordMaxCss`, `wordMinPx`); then
   the red chips fold into "+N" (they outrank the title's floor, invariant 344; `holdReserve`); and only then the title
   below its readable floor (`titleFloorCss`, both its min-width and the floor inside its max-width `titleMaxCss`, since
   the title never flex-shrinks). What never gives way (`rowFixed`) is counted as drawn, never generously (the gaps,
   the line's -10 after a word and the mark's -6, the mark's spinner, "+N"): the title is near the end of the order, so
   a wide estimate would shorten it with room to spare. 2026-12-21, the orchestrator on the size-18 render: "'S…' next
   to a whole 'Permission' is the wrong way round - the title names the item, the kind word only labels it", and
   "red chips outrank the title's floor (title ellipsizes before a red chip folds; time still outranks all)". Every per-character width estimate takes the
   surface's ratio: "+N" (`morePx`), each chip's width (`chipPx`, through `railKeeps` and `railHolds`: the words
   scale, the padding and the 11 px icon don't) and the running mark (`markWhole`, one estimate for its floor and the
   row's reserves, at the size it is drawn, `textPx`). Gaps and paddings are pixels, so below the default size the
   reserves keep their default width (`Math.max(1, ratio)`). The kind word and the title's readable floor count
   each glyph at its Arial-metric width (`GLYPH_12`, the widest font word by word), never a flat rate: 6 px a
   character cut "Review" beside a line that still showed words, 7 cost a title at list 308, and "Searc…" sat beside
   a whole "Permission". 2026-12-21, the rowchips scene at Interface size 18: at
   list 320 "+N" was drawn over the time on two rows (title 103 + "Permission" 74 + the mark 27 + "+2" 24 + gaps 40 =
   268 px in a 224 px middle; beside "Until tomorrow 09:00", 147 px in 112), and at lists 400 and 360 a red chip
   held at its 11 px width was clipped to a sliver; the default size passed. Guarded by
   `tests/time-outranks-floors.test.ts` (Interface sizes 14, 18 and 21: three rows' floors fit at every width down to
   what can't give way; the chips' widths follow the ratio), the status invariant `the-time-outranks-every-floor`
   (sizes 12 to 21) and `scripts/screenshots.mjs --only rowchips`, which runs its narrow checks again at Interface size
   18 (`rowchips-check-ui18`, after checking a 13 px title draws at 17).
