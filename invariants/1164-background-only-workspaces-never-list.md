1164. **Helper workspaces never list** (`background-only-workspaces-never-list`). An agent another plugin runs for
   itself (Paseo's `background: true`, or the `smart-session.helper` label with any value) is never listed, and a
   workspace whose agents, live or remembered archived, were all such helpers is never listed either: not on Home, the
   sidebar view, Quiet, counts and badges, search, the Assistant's lists or notifications. The rule is generic (the
   flag and the label decide, never a plugin's paths): `shared/helper-workspaces.ts`. Follow-up remembers each
   workspace's kind when it first sees each agent (`helper-workspaces.json`, `server/helper-workspaces.ts`), so the
   shared helper workspace stays hidden after its helpers are archived. It fails toward listing: one real agent, live or
   remembered, or Follow-up tracking the workspace, lists it. Show background still shows Paseo's background
   workspaces; helper-only ones stay hidden. Hidden means hidden, nothing more: such a workspace is never Finished and
   never archived by Follow-up (Archive N, `archive_finished`, `finish_status`); the plugin that made it archives its
   own helpers. 2026-12-21, the orchestrator after Smart Session's publish-as helpers piled up as Quiet rows: "keep it
   generic (label + background), with no checks on Smart Session paths". Guarded by `tests/helper-workspaces.test.ts`.
