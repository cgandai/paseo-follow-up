1000. **Follow-up's tools are there on an agent's first turn** (`tools-are-there-on-the-first-turn`).

Every tool Follow-up's text tells an agent to call (the hook, the system prompt, tool descriptions, hints) resolves
under the name the text uses, and Follow-up does what it can to make it callable on the first turn. That is bounded:
a server still connecting when the 10 s hold ends, or a version without the hold, can still miss it on the first try,
and the retry below covers Wait's searches only.
- On every Claude Code session it attaches tools to (natively or through its stdio bridge), Follow-up sets Claude
  Code's own `CLAUDE_CODE_MCP_STARTUP_WAIT_MS` (10 s cap), so the first turn waits until the server serving them has
  connected. A value the session, the daemon or Paseo's provider settings for that provider id already set wins. Claude Code starts an SDK session's first turn without
  waiting for MCP servers (2.1.300+ has the capped hold that changes it), and a ToolSearch for a server still connecting finds nothing. Versions older
  than 2.1.300 have no capped hold, so Follow-up leaves them alone.
- On any version, Wait's text (the text that names the tools to call) says to retry a search that found no Wait tool
  once after a few seconds: the backstop where there is no hold.
- Every `follow_*` and `wait_*` name in that text resolves to a tool some session role has (the union of the roles'
  tools, not each session's own set): the exact name, or the part after `mcp__<server>__`, which is how ToolSearch
  resolves a bare name.

2026-12-17: the Wait adoption check failed once on Claude Code 2.1.220 (an intermittent race). Haiku searched for `wait_prepare_job` while Paseo's MCP was still
connecting, got "No matching deferred tools found", ran the command with plain Bash and reported Done. The brief:
"every tool name Follow-up's injected text ... tells an agent to use must resolve when Claude Code defers MCP tools.
Check ALL hints, not only Wait."

Guarded by `tests/tools-at-first-turn.test.ts` (the env rules, the session-open wiring, every `follow_*`/`wait_*` name in
`shared/agent-text.mjs` resolving to a role's tool) and `scripts/check-wait.mjs` (the env on a live Claude session, and the adoption
case on the installed CLI).
