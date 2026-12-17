# Serving a plugin's agent tools without a process per agent

Follow-up 1.4.0-beta.2 stopped running a `node mcp.mjs` stdio server inside every Claude and Codex session. On the
VM that was 34 processes and about 1.9 GB of private memory, plus one process in every non-Paseo Claude session
because of a user-scope registration. This note is the pattern, written so another plugin (Smart Session next) can
copy it.

## The mechanism (Paseo 0.15+)

`agent.session_open` hands a plugin `request.tools`. Push `AgentToolDefinition`s onto it:

```ts
server.before("agent.session_open", async ({ request }) => {
  if (!Array.isArray(request.tools)) return request; // Paseo 0.14: fall back (below)
  return { ...request, tools: [...request.tools, {
    name: "smart_status",               // [a-z][a-z0-9_]*, ≤64; prefix it (see below)
    description: "One short sentence.",
    input: z.object({ … }),            // zod; the host turns it into JSON Schema and parses input with it
    async execute(input, { agent, paseo, signal }) {
      // runs in your plugin process; agent.id comes from the daemon
      return { text: JSON.stringify(result) };   // or { isError: true, text }
    },
  }] };
});
```

The daemon then lists these tools on the agent's existing Paseo MCP server (`mcp__paseo__<name>` in Claude,
`paseo.<name>` in Codex) and routes calls to `execute` in your plugin process over IPC. No new process, no port, no
token code of your own.

## Why it's better than a per-agent stdio server

- **Memory.** Zero per agent; the calls run in the plugin process you already have.
- **Identity.** `context.agent.id` comes from the daemon's per-agent MCP endpoint and token. A stdio bridge only knows
  `PASEO_AGENT_ID` from its environment, and any local process holding the daemon password could claim any id.
- **Lifecycle.** Tools are detached when the agent closes or the plugin reloads, so nothing outlives your worker.

## Things to get right

1. **Prefix every name** (`follow_`, `smart_`). Plugin tools share one namespace with Paseo's own tools; a collision
   throws and takes down the agent's whole Paseo tool list.
2. **The list is fixed per session open.** There's no `notifications/tools/list_changed`. Attach everything the
   session could need for its lifetime and re-check permissions inside `execute` on every call
   (`server/native-tools.ts`: `attachableTools` vs `availableTools`). Keep that list small: a long tail of rarely used
   tools goes behind a lookup pair (Follow-up's `find_action`/`run_action`), so ~100 schemas don't ride every turn.
3. **No MCP `instructions`.** Put role text in your agent hooks (`SessionStart`, which Claude also fires after
   compaction) and keep tool descriptions short: the Paseo tool list is shared by every plugin. Claude keeps hook
   context for the session, so send it once per session instead of on every prompt (`agent-hook.mjs`:
   `shouldRepeat`). Follow-up's main-agent text was ~1.3k tokens per turn before that change.
4. **Know when the host won't serve them** and fall back to a stdio server for that launch only:
   no `request.tools` (Paseo 0.14), `daemon.mcp.enabled === false` or `injectIntoAgents === false` in
   `config.json`, or the provider's `agents.providers.<id>.paseoTools.enabled === false` / `disabledTools`
   (`nativeToolsAvailable`).
5. **Never register globally.** A user-scope MCP entry (`~/.claude.json`, `~/.codex/config.toml`) starts the
   process in every session on the machine. Check every home Paseo launches with: the defaults,
   `CLAUDE_CONFIG_DIR`/`CODEX_HOME` in `agents.providers.<id>.env`, and zerosub's
   `~/.paseo/zerosub/homes/<id>/`. Zerosub copies the main `.claude.json`'s servers into its homes, so remove the
   entry from the main file too (`server/mcp-registrations.ts`).
6. **Tell the hooks and UI which names the agent has.** Sessions opened before the upgrade keep the old names
   until they reopen. Follow-up sets `FOLLOW_UP_TOOLS=native|stdio` in the agent env and matches both
   name forms wherever it reads tool calls.
7. **Survive your own updates.** A plugin reload (every `paseo plugin update`) drops the tools of every open session,
   and Paseo 0.15.2 has no way for a plugin to re-attach them: it reopens a stale session only before that agent's next
   prompt (`reloadStalePluginSession`). An agent mid-turn keeps listing the tools and every call fails with
   `-32602 Tool <name> not found` until the turn ends. Follow-up writes a per-worker instance id
   (`tools-instance.json`) and, at each native attach, the instance that attached that session
   (`hook-state/native-<agentId>.json`); when they differ the agent hook tells the agent once to use the stdio bridge
   until the session reopens, and names the bridge's tools in its Stop text. `scripts/check-native-tools.mjs` reloads the
   plugin under an open session and checks all three: the native call fails, the bridge works, and the native call
   works again after the next prompt.
8. **Gate on records, not tool names.** Anything that must know whether the agent did something (Follow-up's Stop hook:
   did it sync?) should read a record the RPC handler wrote, because the same call can arrive natively, through the
   stdio server, or through a shell bridge spelled however the agent likes (`node "$FOLLOW_UP_CLI" call …`).
   Follow-up dates a shell call from the end of the previous tool call, so a call that confirmed sync while it ran
   satisfies the check.
9. **Reuse your handlers.** Follow-up records every `server.handle` handler in a map and calls it in-process from
   `execute` with `{ paseo: context.paseo }`, so the stdio bridge and the native tools run the same code.

10. **Be there on the first turn** (invariant `tools-are-there-on-the-first-turn`). Claude Code serves plugin tools as
   deferred MCP tools behind ToolSearch, and it connects MCP servers without blocking (2.1.220 already did): an SDK session
   with ToolSearch starts its first turn before Paseo's MCP is up, and a ToolSearch then finds nothing (it neither waits
   for the still-connecting server nor says so in Paseo's session). The agent does the work without the tool. On every
   Claude Code session it attaches tools to, Follow-up sets Claude Code's own `CLAUDE_CODE_MCP_STARTUP_WAIT_MS` (10 s
   cap; a local server connects well under a second), unless the session or the daemon already sets it
   (`shared/tools-at-first-turn.ts`). Names were never the problem: a bare `select:wait_prepare_job` resolves to
   `mcp__paseo__wait_prepare_job` once the server is up, and `tests/tools-at-first-turn.test.ts` checks that every tool
   name in Follow-up's agent text resolves to a tool a session has. Claude Code before 2.1.300 has no bounded hold
   (only `MCP_CONNECTION_NONBLOCKING`, which also blocks on every claude.ai connector), so Follow-up leaves it alone. The backstop for every version is in Wait's text: a search that found no Wait tool is retried once after a few seconds. Claude Code's `CLAUDE_CODE_MCP_PREWAIT_SERVERS` (wait for named servers only) applies only to a remote session (`--sdk-url`), which Paseo never launches. Measured on 2.1.337 with 12 claude.ai connectors (2026-12-17, 3 runs each): first tool call 3.0 to 3.8 s with the hold, 3.3 to 4.1 s without, so the hold costs nothing you can see.

## Testing it

`scripts/check-native-tools.mjs` starts an isolated daemon with its agent MCP on, attaches tools to fixture
agents, reads each agent's launch config (no per-agent stdio server), then calls a tool over the daemon's MCP
endpoint the way Claude would and checks the caller's identity resolved. `--stdio` runs the old path for comparison.
