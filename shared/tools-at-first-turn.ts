import { baseProvider } from "./provider-support";

/**
 * Follow-up's tools are there on an agent's first turn (invariant: tools-are-there-on-the-first-turn).
 *
 * Follow-up's text (the hook, the system prompt, tool descriptions) tells an agent to call its tools from the first
 * turn: wait_prepare_job for a long command, needs_you before the final reply. Claude Code serves them as deferred MCP
 * tools, loaded through ToolSearch. It connects MCP servers without blocking (2.1.220 already did), and an SDK session
 * with ToolSearch starts its first turn before they're up. A ToolSearch then finds nothing: Paseo's SDK session neither
 * waits for the still-connecting server nor says it's connecting. The agent does the work without the tool (2026-12-17:
 * Haiku on 2.1.220 searched for wait_prepare_job, got "No matching deferred tools found", ran the command with plain
 * Bash and reported Done). The tool's name was never the problem: a bare name resolves once the server is up.
 *
 * Claude Code's own host setting (2.1.300+; older versions have no capped hold) holds the first turn until the
 * session's MCP servers connect, up to this many ms.
 * Follow-up sets it on every Claude Code session it attaches tools to (natively or through its stdio bridge), unless
 * the session's env, the daemon's env or Paseo's provider settings for that provider already set it. A local server connects in well under a second, so the
 * hold is short; the cap bounds a session whose other servers are slow.
 */
export const FIRST_TURN_HOLD_ENV = "CLAUDE_CODE_MCP_STARTUP_WAIT_MS";
export const FIRST_TURN_HOLD_MS = 10_000;

export function holdFirstTurnForTools(
  provider: string,
  env: Readonly<Record<string, string>> | undefined,
  attached: { tools: readonly string[]; stdio: boolean },
  daemonEnv: Readonly<Record<string, string | undefined>> = {},
): Record<string, string> | undefined {
  if (baseProvider(provider) !== "claude" || (!attached.tools.length && !attached.stdio)) return env as Record<string, string> | undefined;
  if (env?.[FIRST_TURN_HOLD_ENV] !== undefined || daemonEnv[FIRST_TURN_HOLD_ENV] !== undefined) return env as Record<string, string> | undefined;
  return { ...env, [FIRST_TURN_HOLD_ENV]: String(FIRST_TURN_HOLD_MS) };
}
