1160. **A question never repeats its title** (`a-question-never-repeats-its-title`). A question whose text only says its
   title again (a short `needs_you` decision, whose title is made from its question) draws those words once: the title.
   Its body leaves them out, and its context, links and options follow. The rule lives in `questionText` (shared/questions.ts),
   the body text every card draws through `QuestionBody`: Home, the workspace view, the panel, the chat card and the
   sheet. A host that draws no title of its own (the card docked under a shown card, `titled={false}`) keeps the question
   as its body, and a long question cut for its title still reads whole. 2026-12-21, from the Assistant's renders: Q1's
   body read "Ship acme-billing's retry change today or wait for Monday?" right under the same title. Guarded by
   `tests/question-not-twice.test.ts`.
