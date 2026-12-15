55. **Dictated text lands in the field** (`dictated-text-lands-in-the-field`). Catch up's mic puts the host's
   transcript into the answer field's own words (`AnswerDraft.words`, invariant 53) at the caret, editable; it never
   sends, and leaving the card mid-recording cancels it. The mic exists only when Paseo's plugin client has
   `usePaseoDictation`; otherwise there is no mic, no key and no empty space, and an unavailable host says why in one
   line instead of doing nothing. 2026-11-18, Tom on 2.2.0: "add a microphone icon to the catch up mode to dictate my
   answer". Guarded by `tests/catch-up-dictation.test.ts`.
