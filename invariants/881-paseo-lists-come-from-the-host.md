881. **Paseo's lists come from the host** (`paseo-lists-come-from-the-host`). The client never lists a Paseo directory
   whole when the app opens. Its workspace and agent subscriptions open with one-row pages (`PASEO_FIRST_PAGE`,
   `AGENT_FIRST_PAGE`). Their updates still cover every entry, and they are the only way a plugin's `subscribe`
   listener gets updates. Which workspaces exist comes from Paseo's replica-backed client state, which the first mounted
   Follow-up surface hands over (`useHostWorkspaces`, `adopt` in `client/home-data.ts`). What the last client kept
   still draws first (invariant 213). A row the state names without its details gets them after the open: one read per
   row, or one listing past `PASEO_DETAIL_MAX`. A host without client state lists once at a surface's mount. A first
   open with nothing kept and no surface on screen lists once after `PASEO_DETAIL_DELAY_MS`. 2026-12-15, the mobile
   perf measurements: on every open, five plugins' client bundles each re-listed what Paseo's replica already held.
   For Follow-up that was 190 KB of workspaces, on the phone's socket in the first seconds. Guarded by
   `tests/paseo-lists.test.ts`, which holds every client `workspaces.list`/`agents.list` call to the reviewed
   one-row and fallback sites ([docs/client.md](docs/client.md#paseos-lists-at-open)).
