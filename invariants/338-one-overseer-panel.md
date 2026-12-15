338. **One Overseer panel** (`one-overseer-panel`). The Overseer's conversation and today's message are one component,
   `OverseerPanel` (`client/overseer-panel.tsx`), drawn in three places: Home's detail pane (the Overseer row selected,
   and nothing selected: it replaced the brief pane), Follow-up's screen with `view=overseer` (the sidebar view's
   Overseer row and the day's chat card; full width, no list) and a phone's full screen. Top to bottom: the header
   (Overseer, its model, Restart when Settings changed it, Open full for the native chat), today's message, What's
   moving, the conversation. A pane at least `PANEL_SIDE_MIN` wide puts the message and the conversation side by side
   (`panelLayout`, `shared/overseer-panel.ts`); narrower panes and phones stack them, message first, with the reply box
   pinned under the scroll (`DockedPane`, invariant 43). Its conversation reads as invariant 1 says (`useTurn`), and an
   Overseer that is off leaves the message and What's moving. Section headers are Home's small caps (`sectionHead`).
   2026-12-08, the Overseer day design: Home's brief pane, its Overseer pane and the sidebar row's chat said three
   things about one day in three places. Guarded by `tests/overseer-panel.test.ts`.
