1101. **A stack's PRs sit together inside the sections** (`prs-stacks-in-sections`). On the Pull requests page there
   is no Group by stack switch: inside every section, a stack's PRs always form one contiguous block, head first and its
   base (next to merge) last, and the block sits where its best PR sorts under the section's own sort (Updated: its
   newest; Waiting longest: its oldest; Title: its first title; Changes: its largest), ties broken by that PR's key,
   never by the order the read came in (`sortRows`). Blocks never change which section a PR sits in or any section's
   count, under any sort. No stack card is drawn. A block of two or more opens with one quiet line (the stack's name,
   where its other PRs sit when the stack is split over sections, Copy stack); a split stack's place tip names the
   other sections' PRs (`stackElsewhere`). Every section's header shows its sort. A saved `prs_group` view choice (2.9's
   switch) is dropped on read without an error. Rows never move under the pointer (invariant 489) and J/K walk the
   order drawn. 2026-12-20, the developer: "I anyway thought the grouping will be inside the existing groups" and "if
   I sort by waiting longest, that means that if one of the PRs, the 3 PRs, is waiting the longest, then it will be
   shown at the start", "I still want to see what needs my review ... the main categories. So don't change that."
   Same day, the review: remove the switch, blocks inside sections are simply how the list reads. Guarded by
   `tests/prs-stacks-in-sections.test.ts` and `tests/pr-stacks.test.ts`.
