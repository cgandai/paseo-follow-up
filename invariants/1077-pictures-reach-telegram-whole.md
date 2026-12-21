1077. **Pictures an agent sends reach Telegram whole, or the developer is told** (`pictures-reach-telegram-whole`).
   `telegram_send`'s images (a path in the sender's own folder, never outside it, or a card picture by its hash) go
   as one photo or one album. Their captions pass the same filter hook as message text (redaction rewrites them, and
   a caption it drops drops the send). Nothing is cut: a caption over Telegram's 1024 characters leaves its picture
   bare and follows as a text message. A picture Telegram refuses, or one that can't be read, is named in a note
   after the pictures with the words that rode on it (a picture that can't be read keeps its caption), never dropped
   silently; the result says `fallback` and every note in `notes`. A network failure throws, and each part is
   recorded once sent, with a digest of its words, so a retry under the same key sends only what's missing (or what
   changed), and a reply to a sent part reaches the sender at once. A decision sent to Telegram about a card with
   pictures (its `links` name the card) sends that card's images as one album first, then the question with its
   buttons as its own message, the one a press settles; when the album can't go, the question still goes alone. With
   Telegram off, the picture loader never loads. 2026-12-19, issue #1076: the developer asked from Telegram to see
   icon options for a decision; the Assistant could only publish a web page and send its link. Guarded by
   `tests/telegram-inbound.test.ts` (1077: one image, an album, an oversize caption, a refused upload, a missing
   picture, a retried network failure, captions through the filter, a decision's album before its question),
   `tests/telegram-decisions.test.ts` (1077: a decision's card pictures go with it),
   `tests/telegram-pictures.test.ts` (1077: paths inside the folder, card hashes, non-images, the 10 MB limit) and
   `tests/telegram-stays-off-start-up.test.ts`.
