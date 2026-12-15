289. **The sidebar step shows only where it helps** (`the-sidebar-step-shows-only-where-it-helps`). "Or make Follow-up
   the whole sidebar" (in `SidebarSetup`, on setup's In your sidebar page and Settings → In the sidebar, with a picture
   of where to pick it) shows only on a Paseo with sidebar views (Follow-up registered its view,
   `markSidebarViewOffered`) and only while Follow-up's view isn't on screen as the sidebar (`useSidebarViewActive`);
   one function decides it, `sidebarSetupShown` (`shared/sidebar-setup.ts`). It is optional and names the place in
   Paseo's own words with a picture of it: Paseo 0.19 gives plugins no way to switch the sidebar view or open Settings →
   Sidebar (the choice is Paseo's app storage; `paseo://settings/sidebar` through `openExternalUrl` routes in-app only
   on Paseo main after 0.19.2). 2026-12-06: a teammate didn't know Follow-up could be the sidebar; only the guide said so.
   Guarded by `tests/sidebar-setup.test.ts`.
