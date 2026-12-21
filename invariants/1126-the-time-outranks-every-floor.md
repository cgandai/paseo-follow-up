1126. **The time outranks every floor** (`the-time-outranks-every-floor`). A desktop Home row's floors (the title's,
   the line's, the running mark's, the rail's "+N" and a red chip's hold) are sized to text, so they follow Paseo's
   Interface size (invariant 479), and every one of them gives way before the time does (invariant 34), at every
   size. They give way in one order against one reserve (`rowReserve`, `shared/home.ts`): the line first, then the
   running mark down to its spinner, then the title's floor (`titleFloorCss`, below `titleLeaves`; both its min-width and the
   floor inside its max-width `titleMaxCss`, since the title never flex-shrinks). `titleLeaves` counts the rest of
   the row as drawn (its gaps, the line's -10 after a word and the mark's -6, the word at 6 px a character, the mark
   at its spinner, "+N"), never generously: the title is the last to give way, so a wide estimate would shorten it
   with room to spare. At the default size no title is shorter than before this rule (a sweep of lists 480 to 300). Every per-character width estimate takes the
   surface's ratio: "+N" (`morePx`), each chip's width (`chipPx`, through `railKeeps` and `railHolds`: the words
   scale, the padding and the 11 px icon don't) and the running mark (`markWhole`, one estimate for its floor and the
   row's reserves, at the size it is drawn, `textPx`). Gaps and paddings are pixels, so below the default size the
   reserves keep their default width (`Math.max(1, ratio)`). 2026-12-21, the rowchips scene at Interface size 18: at
   list 320 "+N" was drawn over the time on two rows (title 103 + "Permission" 74 + the mark 27 + "+2" 24 + gaps 40 =
   268 px in a 224 px middle; beside "Until tomorrow 09:00", 147 px in 112), and at lists 400 and 360 a red chip
   held at its 11 px width was clipped to a sliver; the default size passed. Guarded by
   `tests/time-outranks-floors.test.ts` (Interface sizes 14, 18 and 21: three rows' floors fit at every width down to
   what can't give way; the chips' widths follow the ratio), the status invariant `the-time-outranks-every-floor`
   (sizes 12 to 21) and `scripts/screenshots.mjs --only rowchips`, which runs its narrow checks again at Interface size
   18 (`rowchips-check-ui18`, after checking a 13 px title draws at 17).
