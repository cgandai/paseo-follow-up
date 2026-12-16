949. **A hidden sidebar view does no work** (`a-hidden-sidebar-does-no-work`). Paseo keeps the sidebar view mounted
   while the phone's drawer or a collapsed sidebar is closed. While it is off screen, Follow-up's sidebar view holds
   its last drawing (React's `Activity` in hidden mode, `client/off-screen-hold.tsx`): updates draw nothing, and the
   list catches up in one render when the view shows again. Off screen means the host passes `visible: false`, or, on
   web, an IntersectionObserver can't see the view (Paseo hides the closed drawer with `display: none`). A host that
   says neither (the phone app before a `visible` prop) and a React without `Activity` draw as before; unknown is
   shown, never held. 2026-12-16, the coordinator on the Paseo 0.21 plan: "hidden = (props.visible === false) || (web
   && IntersectionObserver says not intersecting). Hold the last model while hidden, catch up once on show ... keep
   older native hosts as today." Guarded by `tests/off-screen-hold.test.ts` (the rule's truth table; the host's
   `visible: false` holds the list and `true` or no prop draws it; on web the observer holds it while closed and it
   catches up once when it opens; no `Activity` draws as is; the registered sidebar view is held).
