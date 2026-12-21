/**
 * A click draws in its own frame (invariant 1143, `a-click-draws-in-its-frame`), for the moves that change a
 * workspace's own fields: Mark important, Later and Bring back on a workspace, Make main agent, Resume Follow-up, Stop
 * following, the panel's Auto-send switch, and on Paseo's own row Pin / Unpin and a rename. 2026-12-21, the click-timing
 * audit (task ead72c6f): Mark important took ~805 ms at a 300 ms round trip (the RPC, the store write, then the feed
 * push), the Auto-send switch ~895 ms, and Stop following left the row on Home for seconds. The click now puts its
 * patch in client/pending-patches.ts before the request, and every surface reads its workspaces through
 * `withPendingPatches`, beside the removals (shared/optimistic-removals.ts) and the answers in flight
 * (shared/optimistic-answers.ts), so the row moves in the click's frame and nothing moves when the server's copy lands.
 */
import { FACT_REASONS, withoutReasons, type Needs } from "./inbox";

/**
 * What the server's copy shows once it has the patch: a partial shape (an object names only the fields it checks), a
 * predicate (`Boolean`: set at all), or the exact value. Without one, the patch itself.
 */
export type Settle = unknown;
/**
 * A patch on its way: `set` is merged over the workspace (or Paseo's row, `on: PASEO`); `confirmed`: the server
 * replied, kept until its copy shows `settle` (at most CONFIRMED_KEEP_MS). `agents`: Stop following's, the agents
 * whose Follow-up flags it ends (invariant 1142).
 */
export type PendingPatch = { at: number; set: Readonly<Record<string, unknown>>; settle?: Settle; confirmed?: boolean; agents?: readonly string[] };
type Pending = Readonly<Record<string, PendingPatch>>;
/** The namespace of patches on Paseo's own workspace row (client/home-data.ts): its pin and its name. */
export const PASEO = "paseo:";
/** Stop following's key: its entry also ends the workspace's Follow-up flags on its agents' rows (`withoutEndedFacts`). */
export const FOLLOW = "follow";

/** Whether `actual` shows `want` (see Settle). Absent and null are the same. */
export function fits(actual: unknown, want: Settle): boolean {
  if (typeof want === "function") return !!(want as (v: unknown) => unknown)(actual);
  if (want && typeof want === "object" && !Array.isArray(want)) return !!actual && typeof actual === "object" && Object.keys(want).every(k => fits((actual as Record<string, unknown>)[k], (want as Record<string, unknown>)[k]));
  return JSON.stringify(actual ?? null) === JSON.stringify(want ?? null);
}

/**
 * The workspace (or Paseo's row, with `on`) as the developer's patches in flight make it. The same object when nothing
 * applies or it already shows every patch, so caches keyed by identity keep working. Pure.
 */
export function withPendingPatches<T extends { id: string }>(w: T, pending: Pending, on = ""): T {
  const prefix = `${on}${w.id}/`;
  let out = w;
  for (const k in pending) if (k.startsWith(prefix) && !fits(out, pending[k]!.set)) out = { ...out, ...pending[k]!.set };
  return out;
}

/** Confirmed patches the server's copy now shows: nothing left to draw over it. Read from the server's copy. */
export function settledPatches(w: { id: string }, pending: Pending, on = ""): string[] {
  const prefix = `${on}${w.id}/`;
  return Object.keys(pending).filter(k => k.startsWith(prefix) && pending[k]!.confirmed && fits(w, pending[k]!.settle ?? pending[k]!.set));
}

type Agentful = { id: string; mainAgentId: string; prs: readonly { registeredAgentId?: string }[] };
/**
 * Stop following on the click (invariant 1142, `stop-following-ends-follow-ups-flags`): the agents whose Follow-up
 * flags end with the following, as `liveFacts` (server/inbox.ts) decides it: the main agent and its PRs' registered
 * agents, less any agent still on another followed workspace.
 */
export function factAgents(w: Agentful, all: readonly Agentful[]): string[] {
  const kept = new Set(all.filter(o => o.id !== w.id).flatMap(o => [o.mainAgentId, ...o.prs.map(p => p.registeredAgentId)]));
  return [...new Set([w.mainAgentId, ...w.prs.map(p => p.registeredAgentId)])].filter((id): id is string => !!id && !kept.has(id));
}
/** The Stop followings in flight: the entries' keys. */
const follows = (pending: Pending) => Object.keys(pending).filter(k => k.endsWith(`/${FOLLOW}`));
/** The agents a Stop following in flight ends Follow-up's flags on. */
export const endedFactAgents = (pending: Pending): ReadonlySet<string> => new Set(follows(pending).flatMap(k => pending[k]!.agents ?? []));
/**
 * The inbox rows as the worker leaves them once a Stop following lands: Follow-up's PR flags (FACT_REASONS) withdrawn
 * from those agents' rows, their own asks kept. The same array when nothing applies. Pure.
 */
export function withoutEndedFacts<R extends { agentId: string; needs: Needs | null }>(rows: readonly R[], agents: ReadonlySet<string>): readonly R[] {
  if (!agents.size) return rows;
  let changed = false;
  const out = rows.map(r => {
    if (!agents.has(r.agentId)) return r;
    const needs = withoutReasons(r.needs, FACT_REASONS);
    if (needs === r.needs) return r;
    changed = true; return { ...r, needs };
  });
  return changed ? out : rows;
}
/**
 * The Stop followings whose agents this inbox has a row of. An inbox remembers them (client/inbox-store.ts), so only the
 * host that had the agents settles it: another host's rows never carried the flags, which is not the worker ending them.
 */
export const heldFollows = (pending: Pending, rows: readonly { agentId: string }[]): Set<string> => new Set(follows(pending).filter(k => rows.some(r => pending[k]!.agents?.includes(r.agentId))));
/** Stop followings the worker has settled: confirmed, held by this inbox, and no row of its agents carries one of Follow-up's flags. */
export const settledFollows = (pending: Pending, rows: readonly { agentId: string; needs: Needs | null }[], held: ReadonlySet<string>): string[] =>
  follows(pending).filter(k => held.has(k) && pending[k]!.confirmed && withoutEndedFacts(rows, new Set(pending[k]!.agents)) === rows);
