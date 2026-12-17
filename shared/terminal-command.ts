/**
 * A command the developer has to run themselves (`ask-to-run-shows-the-command`): an agent's Action ask (needs_you
 * kind=action, or a task blocked with need=action) carries it as its own field, `command`. Every surface that shows the
 * ask draws it verbatim on one monospace line with Copy and, where the host can open terminals, Open in terminal, which
 * types it into a new terminal tab in that workspace and focuses the tab. It never presses Enter: the developer reviews
 * and runs it. So a command is one line; a multi-line one is refused at the tool, never joined or cut.
 */

/** The longest command a card takes: long enough for a real one-liner, short enough to read before running it. */
export const COMMAND_MAX = 500;

/** The tool's refusal for a command it can't type as one line, telling the agent what to send instead. */
export const COMMAND_LINES_ERROR = "command must be one line: Open in terminal types it without pressing Enter, so a newline would run part of it. Join the steps with && or put them in a script and pass its path.";

/** Why a command can't be taken, or null when it can. */
export function commandError(command: string): string | null {
  if (/[\r\n]/.test(command.trim())) return COMMAND_LINES_ERROR;
  const t = command.trim();
  if (!t) return "command is empty: give the one line the developer runs, or leave command out.";
  if (t.length > COMMAND_MAX) return `Keep command to ${COMMAND_MAX} characters, or put the steps in a script and pass its path.`;
  // Other control characters (escape sequences, a bell, a tab) would act in the terminal instead of being read.
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(t)) return "command has control characters; give it as plain text.";
  return null;
}

/** A taken command as stored: trimmed. Throws the tool's refusal otherwise. */
export function checkedCommand(command: string): string {
  const why = commandError(command);
  if (why) throw new Error(why);
  return command.trim();
}

const SHELL_FENCE = /```[ \t]*(?:sh|bash|shell|zsh|console|shell-session)[ \t]*\r?\n([\s\S]*?)\r?\n?```/gi;

/**
 * Back-compat (before `command`, the instructions said "commands to run: a ```sh block in context"): a context holding
 * exactly one shell code block of one line gives that line as the command, and the context keeps the rest. A leading
 * "$ " prompt is dropped. Two blocks, or a block of several lines, give none: nothing is guessed.
 */
export function commandFromContext(context: string | null | undefined): { command: string; context: string | null } | null {
  if (!context) return null;
  const blocks = [...context.matchAll(SHELL_FENCE)];
  if (blocks.length !== 1) return null;
  const lines = blocks[0][1].split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length !== 1) return null;
  const command = lines[0].replace(/^\$\s+/, "");
  if (commandError(command)) return null;
  const rest = context.replace(blocks[0][0], " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/[ \t]{2,}/g, " ").trim().replace(/[:\s]+$/, "");
  return { command, context: rest || null };
}

/** The slice of Paseo's plugin API Open in terminal uses (`paseo.terminals` on @getpaseo/plugin 0.21). */
export type TerminalApi = {
  create(options: { workspaceId: string; name?: string }): Promise<{ id: string; write(data: string): number }>;
  ref(terminal: { kind: "terminal"; key: string; hostId: string; id: string }): { focus?: () => void };
};

/**
 * Whether this host can open a terminal tab and focus it, so the card shows Open in terminal. Paseo before 0.21 has no
 * `terminals` on the plugin API, or a `ref` that can't focus; a read that throws counts as no. Copy shows either way.
 */
export function canOpenTerminal(terminals: unknown, hostId: string | null): terminals is TerminalApi {
  if (!hostId || !terminals || typeof terminals !== "object") return false;
  const t = terminals as Partial<TerminalApi>;
  if (typeof t.create !== "function" || typeof t.ref !== "function") return false;
  try { return typeof t.ref({ kind: "terminal", key: JSON.stringify([hostId, ""]), hostId, id: "" })?.focus === "function"; } catch { return false; }
}

/**
 * Open in terminal: a new terminal tab in the workspace (on its host: `create` is that host's API), the command typed
 * in as literal text, and the tab focused through the mounted app (`focus`, whose ref names the host). Never a newline
 * or Enter: the developer reads it and runs it. A command that isn't one line is refused here as well as at the tool.
 */
export async function openInTerminal(input: { create: TerminalApi["create"]; focus: TerminalApi["ref"]; workspaceId: string; hostId: string; command: string; name: string }): Promise<string> {
  const command = checkedCommand(input.command);
  const terminal = await input.create({ workspaceId: input.workspaceId, name: input.name });
  terminal.write(command);
  input.focus({ kind: "terminal", key: JSON.stringify([input.hostId, terminal.id]), hostId: input.hostId, id: terminal.id }).focus?.();
  return terminal.id;
}
