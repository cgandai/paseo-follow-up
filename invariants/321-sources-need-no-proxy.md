321. **Sources need no proxy** (`sources-need-no-proxy`). Every outside read works without mcpproxy: `SourceDirectory`
   (server/source-tools.ts) has two hosts behind its one seam. mcpproxy, when it is on PATH, wins and works as before;
   installed but down is still its error, so nothing is read twice. Without it (ENOENT) the **agent reader**
   (server/source-hosts.ts) serves the same discovery, health and reads from the developer's own agent CLI: the servers
   `claude mcp list` (the claude.ai connectors included) and `codex mcp list --json` print, with their health in the
   CLI's words; what tools a server has from one guarded fast-model turn per new server (`source-list`: ToolSearch loads
   them by exact name, and only names ToolSearch itself returned in the event stream are kept, write shapes dropped;
   kept in `source-tools.json`); and each read as one guarded turn (`source-read`) whose result is the stream's
   `tool_use_result`, the whole result, never the model's words, and only for the planned call with its exact
   arguments. Both turns run on the AI-jobs runner (`outside`, the hourly ceiling, the usage record), always Claude (the
   servers are Claude Code's) on the Summaries role's model when it is Claude, else Haiku, with `--setting-sources ""`
   (no hooks, settings, skills or CLAUDE.md; the connectors still load), user-scoped servers passed by `--mcp-config`,
   and the job guard granting exactly ToolSearch and the planned tool; the temp folder and the tool results Claude Code
   keeps on disk for it are removed after each turn. They never create or wake a Paseo agent. A Codex-only server is
   listed but not read ("Reads need Claude Code or mcpproxy."): Codex binds a per-run tool allowlist
   (`-c mcp_servers.<name>.enabled_tools`, verified 2026-12-08) but has no per-call guard yet. A background read of the
   same call reuses its result for `READ_REUSE_MS` (3 h), so the ranker's hourly run costs no new turns; a Retry reads
   again. No string the developer sees says mcpproxy (a row shows only the server it reads), nor Compass or Morning brief (`tests/no-concept-names.test.ts`).
   2026-12-08, the developer: a teammate never set up the brief, and when he looked "it said he needs mcpproxy. Why
   does he need the MCP proxy? I want the morning brief to work for everyone." Guarded by `tests/source-hosts.test.ts`
   (a fake `claude` writing Claude Code's stream) and `tests/brief-sources.test.ts`.
