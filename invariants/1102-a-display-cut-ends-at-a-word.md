1102. **A display cut ends at a word** (`a-display-cut-ends-at-a-word`). Text people read (a title, label, name,
   question or heading) is kept whole where it is only drawn, and the screen wraps or clamps it (`numberOfLines`, Show
   full question). A task's Needs-you question carries the task's whole title (up to `QUESTION_TITLE_MAX`, 300). Where
   a length cap is really needed (a stored field, a GitHub title, a Telegram button, a title made from a question's own
   words, `QUESTION_ASK_TITLE_MAX`), the one helper cuts it: `clipText` (`shared/clip-text.ts`) ends at a word, drops
   trailing punctuation and adds "…", never splits an emoji, and returns text that fits unchanged. A bare
   `.slice(0, N)` on display text is refused by `tests/display-cut.test.ts`; a cut of text nobody reads (a file name,
   likeness tokens, a key) says why with `// blind-cut-ok: <reason>`. 2026-12-20, the developer: "you had your "needs
   you" item title cut off btw": a blocked task's card title was its task's title cut at 120 characters, mid-word, with
   no "…". Guarded by `tests/display-cut.test.ts` and the status invariant of the same id (an open task question whose
   title is a silent prefix of its task's title, or cut inside a word).
