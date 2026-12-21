1130. **A settings help text ships once** (`settings-help-text-ships-once`). Settings search's generated index
   (`shared/settings-index.mjs`, invariant 268) never holds a hint's words: each entry's `hintRef` names where they
   live, a key in the text layer (`shared/text/`), a big feature's `does` (`shared/features.mjs`) or a table row's
   field (`TABLES`, `ROLE_INFO`). The client reads them through its translator (`client/settings-hints.ts`), so the
   words it searches are the words the screen shows, in the developer's language; agents' find_action reads the English
   copy the build writes beside the index (`shared/settings-hints.mjs`, through `shared/settings-agent.mjs`), which the
   client never imports. A settings screen's help text is written in `shared/text/settings.ts` and read with
   `tr("settings.…")`, never as a literal in the screen or a constant. 2026-12-21, found while measuring #1129: 86 help
   texts, about 11 KB raw, were in the compiled client twice, once where the screen shows them and once in the index
   (the fix saved 10,452 raw / 4,958 gzip bytes). Guarded by `tests/settings-help-once.test.ts` (no hint the walk reads
   is a literal, each named with its file and line; the index holds no hint's words; the client reads every hint to
   the English agents get; a hint's words are in one source file; the compiled client carries each hint once).
