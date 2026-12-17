1025. **A hidden measuring node never widens a harness page** (`hidden-measurer-never-widens`). Every harness page
   (`scripts/harness-browser.mjs`, beside invariant 214's plugin switch) takes a hidden `<textarea>` placed directly
   on `<body>` (a text measurer) out of the page's scrollable width (`HIDDEN_MEASURER_RULE`, `position: fixed`, its size unchanged), so a
   "scrolls sideways" check counts only what is drawn. Visible content past the edge still fails it. 2026-12-17: Paseo
   0.21's composer measures text in a hidden `<textarea>` on `<body>`, sized at the desktop width a harness page opens
   at and never resized; after a scene narrowed to phone width it stayed desktop-wide, and 12 phone scenes failed
   their check with nothing visible past the edge. The fix is in the harness, not the scenes. Guarded by
   `tests/harness-hidden-measurer.test.ts`.
