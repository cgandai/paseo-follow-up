/**
 * Only the newest run of each check on a head decides it (invariant 497, `superseded-runs-never-decide`).
 *
 * GitHub keeps every run on a commit: a PR opened with a label gets one workflow run from `opened` and one from
 * `labeled`, a re-run or a second push event adds another, and each run's jobs report as their own check runs under the
 * same name. The rollup lists all of them, so a stale run's failure (or the cancelled run a newer one superseded) read
 * as the head's result and ended a wait while the real run was still queued. Every reader of a head's checks goes
 * through `latestChecks` first: one entry per check (its kind and name), the one created last.
 *
 * Order: GitHub's numeric id (`databaseId` in GraphQL, `id` in REST, GitLab's job `id`) grows with creation, so a newer
 * run that is still queued (no start time yet) wins over an older one that already finished. Without an id the start
 * time decides, then the creation time; without either the later entry in the list.
 */
export type CheckLike = {
  __typename?: string; name?: string | null; context?: string | null;
  databaseId?: number | string | null; id?: number | string | null;
  startedAt?: string | null; started_at?: string | null; createdAt?: string | null; created_at?: string | null;
};

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const time = (v: unknown): number | null => {
  const n = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** What makes two entries the same check: a status context and a check run never replace each other. */
export const checkKey = (c: CheckLike): string => `${c.__typename === "StatusContext" || (!c.name && c.context) ? "status" : "run"}:${c.name ?? c.context ?? ""}`;

/** Whether `b` was created after `a` (see the order above). */
function newer(a: CheckLike, b: CheckLike): boolean {
  const ia = num(a.databaseId ?? a.id), ib = num(b.databaseId ?? b.id);
  if (ia !== null && ib !== null && ia !== ib) return ib > ia;
  const sa = time(a.startedAt ?? a.started_at), sb = time(b.startedAt ?? b.started_at);
  if (sa !== null && sb === null) return true; // started vs not started yet: the queued one is the newer run
  if (sa === null && sb !== null) return false;
  if (sa !== null && sb !== null && sa !== sb) return sb > sa;
  const ca = time(a.createdAt ?? a.created_at), cb = time(b.createdAt ?? b.created_at);
  if (ca !== null && cb !== null && ca !== cb) return cb > ca;
  return true; // no order known: the later entry in the list
}

/** One entry per check, the newest run of each, in the order each check first appeared. Unnamed entries are kept as they are. */
export function latestChecks<T extends CheckLike>(checks: readonly T[]): T[] {
  const best = new Map<string, { at: number; c: T }>();
  const out: (T | null)[] = [];
  for (const c of checks) {
    if (!c || (!c.name && !c.context)) { out.push(c); continue; }
    const key = checkKey(c);
    const seen = best.get(key);
    if (!seen) { best.set(key, { at: out.length, c }); out.push(c); continue; }
    if (newer(seen.c, c)) { out[seen.at] = c; seen.c = c; }
  }
  return out.filter((c): c is T => c !== null);
}
