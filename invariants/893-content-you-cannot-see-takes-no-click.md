893. **Content you can't see takes no click** (`content-you-cannot-see-takes-no-click`). The previous workspace view
   (`WorkspaceView`, `client/panel.tsx`) draws one column until it knows its width, then, measured wide, its columns:
   a new tree, so every card mounts again. Until it's measured (`held`: not on a phone, width 0) its content is drawn
   but unseen (opacity 0) and takes no click (`pointerEvents="none"`), and `Columns` takes none while it waits, unseen,
   for the cards' heights (invariant 415). So a click never lands on a card that is about to be replaced, and a test
   driver waits until the card can take it. 2026-12-16: at 2560 the first click on a question's More context in Home's
   pane did nothing and the second opened it (1920 stays one column, so it was fine). Guarded by
   `tests/panel-held-until-measured.test.ts`.
