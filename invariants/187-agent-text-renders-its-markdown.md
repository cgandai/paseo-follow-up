187. **Agent text renders its Markdown everywhere** (`agent-text-renders-its-markdown`). Every surface that shows text
   an agent wrote (a question and its title, a reply in Needs you, an Activity line and note, a card, PR or workspace
   title, a Chat row) draws it with `RichText`, and every `RichText` reads it as Markdown through one inline parser
   (`shared/markdown.ts` `parseInline`; card text's `shared/card-md.ts` reads its marks with it too): no raw backtick
   or `**` reaches the screen. Short text (`plain`, a search hit, three lines or fewer) stays one `<Text>` that clamps
   exactly, marks styled and blocks run inline, so a one-line title keeps its code and bold; longer text lays out its
   blocks. 2026-11-30, live on 2.6.0-beta.12: Needs-you titles and replies and Activity's "Task done" notes showed raw
   backticks (Markdown was opt-in, `markdown={colors}`, and only the Chat section opted in), and a bullet starting
   with bold inline code showed its asterisks (the closing-marker scan started one past the opening backtick and
   skipped the closing `**`). 2026-12-19, on 2.9.0-beta.11: Home's answer chips drew an option's label in a plain
   `<Text>` ("`30_000` ms" with its backticks, client/row-chips.tsx), and so did a brief's links, a question's context
   links and the linked items' Undo line; the card that shows a cut line whole (client/line-hover.tsx) set its words as
   raw text. Each draws through `RichText plain`, the card's spans come from `cardRuns` (client/rich-text.tsx, through
   the one parser), and the scan's agent fields name `chip.label`, `l.label`, `link.label` and `removed.label`. Guarded
   by `tests/markdown.test.ts` (the parser case, every RichText mode, the one-parser scan, the card's runs) and
   `tests/rich-text.test.ts` (agent-written fields, titles and labels included, never in a plain `<Text>`).
