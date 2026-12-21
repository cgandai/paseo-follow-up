/**
 * Helper workspaces never list (invariant `background-only-workspaces-never-list`). Another plugin's helper agents
 * (Paseo's `background: true`, or the `smart-session.helper` label with any value) are no one's work: a workspace that
 * only ever held such agents is never a Home row, a sidebar row, a Quiet row, a count, a search hit or an Assistant
 * list entry, and never Finished (Follow-up never tracks it, so Archive N, `archive_finished` and `finish_status` never
 * see it; the plugin that made it archives its own helpers). Generic on purpose: the flag and the label decide, never a
 * plugin's paths or names.
 *
 * Follow-up remembers, per workspace, whether it has seen a helper agent there and whether it has seen a real one
 * (`HelperMemo`), when it first sees each agent, live or archived: Paseo's lists leave background agents and archived
 * agents out, so without the memo the shared helper workspace (every helper archived seconds after its run) would
 * look empty and list again. Fails toward listing: a workspace is hidden only when a helper was seen there and no real
 * agent ever was, and a workspace Follow-up tracks is never hidden.
 */

/** The label another plugin puts on its helper agents (Smart Session's publish-as helper: `publish-as`). Any value counts. */
export const HELPER_LABEL = "smart-session.helper";

export type HelperAgentFacts = { background?: unknown; labels?: Record<string, string> | null } | null | undefined;

/** A helper: Paseo's background flag, or the helper label with any value. */
export const isHelperAgent = (agent: HelperAgentFacts): boolean =>
  agent?.background === true || (!!agent?.labels && Object.prototype.hasOwnProperty.call(agent.labels, HELPER_LABEL));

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
 * The workspaces never listed: a helper seen, no real agent seen (live or archived), no live real agent in `live`
 * (the directory's rows, in case the memo missed one), and not tracked by Follow-up.
 */
export function helperOnlyWorkspaces(memo: HelperMemo, live: readonly (HelperAgentFacts & { workspaceId?: string | null })[] = [], tracked: Iterable<string> = []): string[] {
  const real = new Set<string>(tracked);
  for (const a of live) if (a?.workspaceId && !isHelperAgent(a)) real.add(a.workspaceId);
  return Object.entries(memo).filter(([id, m]) => m.helper && !m.real && !real.has(id)).map(([id]) => id).sort();
}
