1140. **An answered question leaves the card** (`an-answered-question-leaves-the-card`). An open card with several
   questions draws, counts and sends only what it still asks (`stillAsked`, `shared/brief.ts`): a decision with a
   recorded answer leaves it at once, whatever answered it (a partial Send such as "Send 1 of 2", another surface, the
   chat, an agent, before the page loaded: the card follows its workspace's store, so a page that shows only the chat
   draws it too), the header's "N of M picked" counts what is left, and one question left reads as a one-question
   card. A pick left on a question answered elsewhere never goes out again, and an image pasted on the whole card stays with
   the question left. The brief keeps every decision, so the
   answered card lists each with its pick once the last is answered. One `BriefCard` draws the card in the chat, Home,
   the side panel, the pill's sheet and on phones. 2026-12-21, the developer: a card held two questions ("0 of 2
   picked"); after sending an answer to question 1 only, question 1 stayed in the card and the header still read "0 of
   2 picked". Guarded by `tests/partial-answer-leaves-card.test.ts`, the status invariant of the same name in
   `INVARIANTS`, and `scripts/screenshots.mjs --only partial-answer` (the chat at 1440, light and dark, and Home on a
   390 phone, before and after the send).
