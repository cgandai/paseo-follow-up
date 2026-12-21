/**
 * Helper workspaces never list (invariant `background-only-workspaces-never-list`). Another plugin's helper agents
 * (Paseo's `background: true`, or any `<plugin>.helper` label with any value, such as `smart-session.helper`) are no
 * one's work: a workspace that only ever held such agents is a background workspace. It lists only when the developer
 * turns Show background on (Home's Display menu), like Paseo's own background workspaces, and it is never Finished
 * (Follow-up never tracks it, so Archive N, `archive_finished` and `finish_status` never see it; the plugin that made
 * it archives its own helpers). Generic on purpose: the flag and the label's `.helper` suffix decide, never a plugin's
 * name or paths.
 *
 * Follow-up remembers, per workspace, whether it has seen a helper agent there and whether it has seen a real one
 * (`HelperMemo`), when it first sees each agent, live or archived: Paseo's lists leave background agents and archived
 * agents out, so without the memo the shared helper workspace (every helper archived seconds after its run) would
 * look empty and list again. Fails toward listing: a workspace is a helper-only one only when a helper was seen there
 * and no real agent ever was, and a workspace Follow-up tracks never is.
 */

/** A helper label's key ends with this: `<plugin>.helper` (for example `smart-session.helper`). Any value counts. */
export const HELPER_LABEL_SUFFIX = ".helper";
/** Whether a label key names a helper: `<plugin>.helper`, with a non-empty plugin part. */
export const isHelperLabel = (key: string): boolean => key.length > HELPER_LABEL_SUFFIX.length && key.endsWith(HELPER_LABEL_SUFFIX);

export type HelperAgentFacts = { background?: unknown; labels?: Record<string, string> | null } | null | undefined;

/** A helper: Paseo's background flag, or a `<plugin>.helper` label with any value. */
export const isHelperAgent = (agent: HelperAgentFacts): boolean =>
  agent?.background === true || (!!agent?.labels && typeof agent.labels === "object" && Object.keys(agent.labels).some(isHelperLabel));

/** What Follow-up has seen in one workspace: a helper agent, a real one. Both sticky. */
export type HelperMark = { helper: boolean; real: boolean };
export type HelperMemo = Readonly<Record<string, HelperMark>>;

/** The memo after seeing `agent` (its workspace, its kind). Unchanged (the same object) when nothing new was learned. */
export function seeAgent(memo: HelperMemo, agent: HelperAgentFacts & { workspaceId?: string | null }): HelperMemo {
  const id = agent?.workspaceId;
  if (!id) return memo;
  const had = memo[id];
  const helper = isHelperAgent(agent);
  if (helper ? had?.helper : had?.real) return memo;
  return { ...memo, [id]: { helper: (had?.helper ?? false) || helper, real: (had?.real ?? false) || !helper } };
}

/**
 * The helper-only workspaces (listed only with Show background on): a helper seen, no real agent seen (live or
 * archived), no live real agent in `live` (the directory's rows, in case the memo missed one), and not tracked.
 */
export function helperOnlyWorkspaces(memo: HelperMemo, live: readonly (HelperAgentFacts & { workspaceId?: string | null })[] = [], tracked: Iterable<string> = []): string[] {
  const real = new Set<string>(tracked);
  for (const a of live) if (a?.workspaceId && !isHelperAgent(a)) real.add(a.workspaceId);
  return Object.entries(memo).filter(([id, m]) => m.helper && !m.real && !real.has(id)).map(([id]) => id).sort();
}
