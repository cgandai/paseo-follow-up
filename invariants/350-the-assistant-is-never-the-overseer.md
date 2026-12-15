350. **The Assistant is never the Overseer** (`the-assistant-is-never-the-overseer`). In 2.8.0 the Overseer was renamed
   the Assistant: every string a person or an agent reads (UI labels, the Home and sidebar row, the panel, Settings,
   accessibility labels, toasts, tool descriptions, the Assistant's own prompt, README and docs/) says Assistant, and
   "agent" stays the word for the workers, so the Assistant never reads as just any agent. Internals keep the old
   word so nothing breaks for an existing install or an agent's prompt: tool names (`follow_overseer_*`,
   `overseer_*`), RPC names (`follow.overseer-*`), settings keys (`enable_overseer`, the `overseer` role and feature
   ids), stored ids and kinds (`overseer-forward`, `ask:overseer`), file and module names, and data paths
   (`overseer.json`, `overseer-digest.json`, `overseer-home`). Old forwards in chats keep being read
   ("From the developer via Overseer:", `FORWARD_PREFIXES`), search still finds the row by its old name
   (`overseerMatches`). Paseo's workspace and agent are titled Assistant (`assistantTitle`, `nameWorkspace`,
   `server/overseer.ts`: once per worker, on start and the 10-minute check, through set_workspace_title and
   update_agent): a workspace with no title (Paseo showed its folder, `overseer-home`) or one titled
   `LEGACY_OVERSEER_TITLE`, and an agent titled that; a name the developer gave either stays, and the folder (a data
   path) keeps its name. Guarded by `tests/overseer.test.ts` and `tests/no-overseer-in-ui.test.ts` (every string, JSX text and regex in
   `client/`, `shared/`, `server/`, `scripts/` and the entry files, and the prose of docs/, changes/, skills/, README,
   OVERVIEW and PRODUCT; each exemption with its reason).
