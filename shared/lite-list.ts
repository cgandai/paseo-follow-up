import { z } from "zod";
import { lazySchema } from "./lazy-schema";
import { finishedBatch, finishedPr, finishedPrAction, finishedQuestion, finishedTask, prState, recordedSettled } from "./finished";
import { isRepair } from "./send-words";
import { recoveryBatch } from "./follow-up";
import { IN_PROGRESS_MAX_MS } from "./send-decision";
import { prUrl } from "./forge";
import { replyRecorded, type Communication } from "./communication";

/**
 * a-list-carries-live-work (invariant 900). follow.list and the workspaces feed carry each workspace's live work in
 * full, the settled items a list surface still draws, and only a count of the rest. Settled history is one read away:
 * the workspace view reads follow.get, its Activity card pages follow.activity, the Activity page reads follow.log, and
 * agent tools read the stored workspace.
 *
 * 2026-12-16, on the live store: follow.list was ~3 MB and 82% of it was settled history
 * (merged PRs alone 1.2 MB: the history cap kept 30 settled questions, batches and PR actions, but every merged PR and
 * every done task). Home, the sidebar and the row badges drew none of it except the PR chip, so a phone downloaded,
 * parsed and validated ~2.5 MB on every open for one chip.
 *
 * What a list surface still reads from a settled item, and so what stays (each rule time-independent, so ListCache's
 * per-object projection and the feed's patches still hold):
 * - a settled PR a live item names (a task's afterPrs, a question's prKey, a live PR action);
 * - a merged PR whose deploy is still pending or partial: the Done gate waits on it (shared/model.ts completionGate);
 * - a settled PR with no complete read and no recorded state: the gate asks for a refresh;
 * - the last PR in stack order: the chip names it when nothing is open; it and every live PR keep their ancestors, so
 *   stack order (depth by parent) is the whole list's;
 * - a done task whose sent reply isn't recorded yet (a Done blocker), and a task a kept question belongs to;
 * - a live task's question, answered or closed (whether the task still waits on the developer);
 * - a blocked batch nobody moved on from (Needs you), an uncertain PR action ("Check the outstanding PR action"), and
 *   every live question, batch, task and PR action.
 * - the newest completed messages behind the view's DONE_REPAIRS done repairs, and in-progress ones that may still hold
 *   their tasks;
 * Every other settled PR goes in `settledPrs` (settledPrSchema): search still finds a merged PR by title, a brief's "#N"
 * still links it, the chip still counts it, and the view's first frame still draws it. Other settled items leave only their count in `settled`.
 */
export const settledCountsSchema = lazySchema(() => z.object({ prs: z.number(), tasks: z.number(), questions: z.number(), batches: z.number(), prActions: z.number() }));
export type SettledCounts = z.infer<typeof settledCountsSchema>;
/**
 * A settled PR the list carries only to find, link and count it: search (number, title, stack), "#N" links in a brief
 * (prLink), and the workspace view's first frame (provisionalWorkspace rebuilds it, so the PR count, the stack folds and
 * "N PRs shipped" read as the full read will). Its checks, deploy and reviews wait for the read.
 */
export const settledPrSchema = lazySchema(() => z.object({ key: z.string(), repo: z.string(), number: z.number(), stack: z.string(), parent: z.string().nullable(), state: z.enum(["MERGED", "CLOSED"]),
  snapshot: z.object({ title: z.string(), url: z.string().optional(), prWorkflow: z.enum(["graphite", "github", "gitlab"]).optional() }).nullable() }));
export type SettledPr = z.infer<typeof settledPrSchema>;

type Snap = { state: string; complete?: boolean; title?: string; url?: string; prWorkflow?: "graphite" | "github" | "gitlab"; mergedAt?: string | null; deployment?: { state: string } | null } | null | undefined;
type P = { key: string; repo: string; number: number; stack: string; parent: string | null; snapshot?: Snap; recordedState?: "OPEN" | "MERGED" | "CLOSED" | null };
type T = { id: string; status: string; movedTo?: unknown; afterPrs?: readonly string[]; communication?: Communication | null };
type Q = { id: string; taskId?: string | null; prKey?: string | null; answer?: unknown; closed?: unknown } & Parameters<typeof finishedQuestion>[0];
type B = { state: string; settledAt: string | null; sentAt: string | null; movedOn?: unknown; inProgress?: boolean | null; tasks: readonly { key: string; kind: string }[] };
type A = { state: string; prs: readonly string[] };
type W = { heldTasks?: readonly { task: { key: string } }[] | null; prs: readonly P[]; obligations: readonly T[]; questions: readonly Q[]; batches: readonly B[]; prActions: readonly A[]; settled?: SettledCounts; settledPrs?: SettledPr[] };

/**
 * Each PR's parent read once (a-check-costs-linear-in-its-workspace): the in-workspace parent of each PR, and the last
 * PR in stack order (parents before children, then by number, as shared/attention.ts stackOrder), depth memoised.
 */
function stackFacts(prs: readonly P[]): { parentOf: Map<string, P | undefined>; last: P | undefined } {
  const byKey = new Map<string, P>(); for (const p of prs) if (!byKey.has(p.key)) byKey.set(p.key, p);
  const parentOf = new Map<string, P | undefined>();
  for (const p of prs) { const parent = p.parent; parentOf.set(p.key, parent === null ? undefined : byKey.get(parent)); }
  const depth = new Map<string, number>();
  const depthOf = (start: P): number => {
    const chain: P[] = []; const on = new Set<string>(); let at: P | undefined = start; let base = -1;
    while (at) { const known = depth.get(at.key); if (known !== undefined) { base = known; break; } if (on.has(at.key)) break; chain.push(at); on.add(at.key); at = parentOf.get(at.key); }
    for (let i = chain.length - 1; i >= 0; i--) depth.set(chain[i]!.key, base + chain.length - i);
    return depth.get(start.key)!;
  };
  let last: P | undefined, lastDepth = -1;
  for (const p of prs) { const d = depthOf(p); if (d > lastDepth || d === lastDepth && p.number >= last!.number) { last = p; lastDepth = d; } }
  return { parentOf, last };
}

/** How many done repairs the workspace view lists (shared/task-rows.ts repairRows' default). */
export const DONE_REPAIRS = 20;
const at = (s: string | null | undefined) => { const t = Date.parse(s ?? ""); return Number.isFinite(t) ? t : 0; };
/**
 * The completed messages repairRows reads its done rows from: newest first, until DONE_REPAIRS distinct repair keys
 * that no unfinished message also holds (those rows are open, not done).
 */
/**
 * The completed in-progress messages that may still hold their tasks (shared/send-decision.ts inProgressHolds: settled
 * less than IN_PROGRESS_MAX_MS ago). Time-independent: one settled more than that before the newest can't hold while
 * the newest has settled, whatever the time.
 */
function holdingBatches(batches: readonly B[]): Set<B> {
  const held = batches.filter(b => b.state === "completed" && !!b.inProgress && !!b.settledAt);
  const newest = Math.max(0, ...held.map(b => at(b.settledAt)));
  return new Set(held.filter(b => at(b.settledAt) >= newest - IN_PROGRESS_MAX_MS));
}
function doneRepairBatches(batches: readonly B[], holding: ReadonlySet<B>, held: readonly { task: { key: string } }[] = []): Set<B> {
  // repairRows skips a key an open message holds (its `seen`), which is at most these: so once DONE_REPAIRS collected
  // keys are outside them, repairRows has its DONE_REPAIRS rows inside what is kept, whatever else it skips.
  const open = new Set([...batches.filter(b => !finishedBatch(b) || holding.has(b)).flatMap(b => b.tasks.map(t => t.key)), ...held.map(h => h.task.key)]);
  const done = batches.filter(b => b.state === "completed" && !b.inProgress && !!b.sentAt && !recoveryBatch(b as never)).sort((a, b) => at(b.settledAt ?? b.sentAt) - at(a.settledAt ?? a.sentAt));
  const out = new Set<B>(); const keys = new Set<string>(); let rows = 0;
  for (const b of done) {
    if (rows >= DONE_REPAIRS) break;
    const fresh = b.tasks.filter(t => isRepair(t as never) && !keys.has(t.key));
    if (!fresh.length) continue;
    out.add(b);
    for (const t of fresh) { keys.add(t.key); if (!open.has(t.key)) rows++; }
  }
  return out;
}

const deployPending = (p: P) => p.snapshot?.state === "MERGED" && (p.snapshot.deployment?.state === "pending" || p.snapshot.deployment?.state === "partial");

/**
 * The workspace with only what the lists draw (rules above) and the count of what it left out. Pure and idempotent:
 * an entry already lite keeps its counts. Unchanged (same object) when nothing is settled.
 */
export function liteHistory<X extends W>(w: X): X & { settled?: SettledCounts; settledPrs?: SettledPr[] } {
  const liveTasks = w.obligations.filter(o => !finishedTask(o));
  const covers = new Set(liveTasks.flatMap(o => [(o as { coveredBy?: string }).coveredBy, ...w.questions.filter(q => q.taskId === o.id).map(q => q.id)]).filter((x): x is string => !!x));
  // A live task reads its question even once it's answered or closed (shared/questions.ts taskQuestion, waitsOnDeveloper).
  const questions = w.questions.filter(q => !finishedQuestion(q, covers) || covers.has(q.id));
  // The workspace view's repairs (shared/task-rows.ts repairRows) draw the newest DONE_REPAIRS done repairs from the
  // newest completed messages, and an in-progress one may still hold its tasks: its first frame draws from this copy.
  const holding = holdingBatches(w.batches);
  const doneMessages = doneRepairBatches(w.batches, holding, w.heldTasks ?? []);
  const batches = w.batches.filter(b => !finishedBatch(b) || b.state === "blocked" && !b.movedOn || holding.has(b) || doneMessages.has(b));
  // An uncertain PR action still asks the developer to check it (completionGate), though nothing more will be sent.
  const prActions = w.prActions.filter(a => !finishedPrAction(a) || a.state === "uncertain");
  const keptTaskIds = new Set(questions.map(q => q.taskId).filter((x): x is string => !!x));
  const obligations = w.obligations.filter(o => !finishedTask(o) || keptTaskIds.has(o.id) || o.status === "done" && !!o.communication && !replyRecorded(o.communication));
  const named = new Set<string>([...liveTasks.flatMap(o => o.afterPrs ?? []), ...questions.map(q => q.prKey).filter((x): x is string => !!x), ...prActions.flatMap(a => a.prs)]);
  // Stack order is by depth (parents first): the live PRs and the last PR keep every ancestor, so their depth, and so
  // which PR the chip names, is the one the whole list gives.
  const { parentOf, last } = stackFacts(w.prs);
  const chained = new Set<string>();
  const chain = (p: P | undefined) => { while (p && !chained.has(p.key)) { chained.add(p.key); p = parentOf.get(p.key); } };
  for (const p of w.prs) if (!finishedPr(p)) chain(p);
  chain(last);
  const keep = (p: P) => !finishedPr(p) || chained.has(p.key) || named.has(p.key) || named.has(String(p.number)) || deployPending(p)
    || !p.snapshot?.complete && !recordedSettled(p);
  const prs = w.prs.filter(keep);
  const cut = { prs: w.prs.length - prs.length, tasks: w.obligations.length - obligations.length, questions: w.questions.length - questions.length, batches: w.batches.length - batches.length, prActions: w.prActions.length - prActions.length };
  if (!cut.prs && !cut.tasks && !cut.questions && !cut.batches && !cut.prActions) return w as X & { settled?: SettledCounts; settledPrs?: SettledPr[] };
  const was = w.settled;
  const settled = { prs: cut.prs + (was?.prs ?? 0), tasks: cut.tasks + (was?.tasks ?? 0), questions: cut.questions + (was?.questions ?? 0), batches: cut.batches + (was?.batches ?? 0), prActions: cut.prActions + (was?.prActions ?? 0) };
  const settledPrs = [...w.settledPrs ?? [], ...w.prs.filter(p => !keep(p)).map((p): SettledPr => ({ key: p.key, repo: p.repo, number: p.number, stack: p.stack,
    parent: p.parent, state: prState(p) === "CLOSED" ? "CLOSED" : "MERGED",
    // The url only when it isn't the one prUrl gives (every GitHub PR's is).
    snapshot: p.snapshot ? { title: p.snapshot.title ?? "", ...(p.snapshot.url && p.snapshot.url !== prUrl(p.repo, p.number) ? { url: p.snapshot.url } : {}), ...(p.snapshot.prWorkflow ? { prWorkflow: p.snapshot.prWorkflow } : {}) } : null }))];
  return { ...w, prs, obligations, questions, batches, prActions, settled, settledPrs };
}

/** How many PRs the workspace has, the ones the list left out counted too (the chip's "+N"). */
export const prTotal = (w: { prs: readonly unknown[]; settledPrs?: readonly unknown[] }): number => w.prs.length + (w.settledPrs?.length ?? 0);
/** Every PR a row's text may name, the settled ones the list carries only as links too (for prLinksByNumber). */
export const linkablePrs = <P>(w: { prs: readonly P[]; settledPrs?: readonly SettledPr[] }): readonly (P | SettledPr)[] => w.settledPrs?.length ? [...w.prs, ...w.settledPrs] : w.prs;
