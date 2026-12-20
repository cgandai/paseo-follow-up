1097. **A count never covers its icon** (`a-count-never-covers-its-icon`). A count on an icon button (the one sidebar
   row's Catch up and Pull requests, invariant 932, and Settings' picture of that row) sits beside the icon, raised to
   its top-right corner, never on the icon's box, and inside its own button: the button widens by the count, so the
   count never reaches the next button, and stays below the button's top, since the host clips the sidebar row. One
   layout places it, `cornerCountLayout` in `shared/sidebar-rows.ts`, for 1, 10 and 99+ on a desktop and a phone.
   2026-12-20, the developer: "The pull requests page icon is blocked from view when there are PRs to review, make
   sure the icons are always seen". Guarded by `tests/corner-count.test.ts` and the harness scene
   `scripts/shots/corner-count.mjs`, which measures every count against its icon in the browser on a 390 px phone and at the panel width.
