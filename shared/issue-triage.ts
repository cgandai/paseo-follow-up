import { z } from "zod";
import { lazySchema } from "./lazy-schema";

/**
 * Issue triage: the Pull requests page's Issues view (docs/prs.md#issues). One repository's open issues nobody has
 * decided on yet, one at a time, with one key per decision, and Undo on each. Pure, so the page, the worker and the
 * agent tool compute the same queue, words and plan.
 *
 * A decision is one of DECISIONS. Each says what GitHub gets (`forge`), what Undo sends back (`undo`), and the one
 * key that makes it. Closing asks nothing GitHub doesn't need: Duplicate asks only which issue (`needs: "issue"`).
 */

export const DECISIONS = ["mine", "duplicate", "not_planned", "completed", "agent"] as const;
export type Decision = (typeof DECISIONS)[number];

export type DecisionSpec = {
  /** The button's words, and the row's word once made. */
  label: string; done: string;
  /** The one key (desktop web): plain, no modifier, not one the list walk uses (J K O G S X /). */
  key: string;
  icon: string;
  /** What GitHub gets. `assign`: the developer is assigned; `close`: closed with this reason; `none`: GitHub is untouched. */
  forge: { kind: "assign" } | { kind: "close"; reason: "DUPLICATE" | "NOT_PLANNED" | "COMPLETED" } | { kind: "none" };
  /** The one thing the decision asks before it runs: the issue this one duplicates. */
  needs?: "issue";
  /** What Undo sends: unassign, reopen, or nothing on GitHub (the hand-off's workspace stays; Undo only puts the issue back). */
  undo: "unassign" | "reopen" | "none";
  /** On hover: what the decision does, in the developer's words. */
  tip: string;
};

export const DECISION: Record<Decision, DecisionSpec> = {
  mine: { label: "Mine", done: "You follow up", key: "F", icon: "UserCheck", forge: { kind: "assign" }, undo: "unassign",
    tip: "Keep it open and assign it to you, so it leaves the queue and waits on you." },
  duplicate: { label: "Duplicate…", done: "Duplicate", key: "D", icon: "Copy", forge: { kind: "close", reason: "DUPLICATE" }, needs: "issue", undo: "reopen",
    tip: "Close it as a duplicate of another issue. GitHub links the two." },
  not_planned: { label: "Not planned", done: "Not planned", key: "N", icon: "CircleSlash", forge: { kind: "close", reason: "NOT_PLANNED" }, undo: "reopen",
    tip: "Close it as not planned: obsolete, won't do, or can't reproduce." },
  completed: { label: "Done", done: "Closed as done", key: "C", icon: "CircleCheck", forge: { kind: "close", reason: "COMPLETED" }, undo: "reopen",
    tip: "Close it as completed: it was fixed or done elsewhere." },
  agent: { label: "To an agent", done: "Handed to an agent", key: "H", icon: "Bot", forge: { kind: "none" }, undo: "none",
    tip: "Start a workspace for it, the way New starts work from an issue. The issue stays open." },
};

/** The order the decision bar and the keys sheet list them. */
export const DECISION_ORDER: readonly Decision[] = ["mine", "duplicate", "not_planned", "completed", "agent"];

/** Undo stays on a decided row and in its toast this long. */
export const TRIAGE_UNDO_MS = 10 * 60_000;
/** Issues one read asks for (GitHub's page). */
export const TRIAGE_PAGE = 50;
/** Decisions kept per repository (the newest), enough for Decided today and Undo. */
export const DECISIONS_KEPT = 200;

export type TriageIssue = {
  number: number; title: string; url: string; author: string | null; createdAt: number; updatedAt: number;
  labels: { name: string; color: string }[]; comments: number; reactions: number; body: string;
  /** A workspace already on it (issueWorkspaces): Hand to an agent offers Open workspace instead. */
  workspace?: { id: string; title: string } | null;
};

export type DecisionRecord = {
  repo: string; number: number; title: string; decision: Decision; at: number; by: "developer" | "agent";
  duplicateOf?: number; workspaceId?: string;
  /** "done" once GitHub confirmed, "running" while it's out, "failed" with GitHub's words. */
  state: "running" | "done" | "failed"; reason?: string;
  undone?: number;
};

export type TriageView = {
  repo: string | null;
  /** Repositories the developer can pick from: those with PRs on the page and the ones tracked workspaces follow. */
  repos: string[];
  /** Open issues with no assignee, newest first, less the ones decided here and not undone. */
  queue: TriageIssue[];
  /** Today's decisions in this repository, newest first, each with Undo while it's offered. */
  decided: DecisionRecord[];
  at: number | null; reading: boolean; error: string | null; total: number | null;
};

export const triageIssueSchema = lazySchema(() => z.object({
  number: z.number().int().positive(), title: z.string(), url: z.string(), author: z.string().nullable(), createdAt: z.number(), updatedAt: z.number(),
  labels: z.array(z.object({ name: z.string(), color: z.string() })), comments: z.number(), reactions: z.number(), body: z.string(),
  workspace: z.object({ id: z.string(), title: z.string() }).nullable().optional(),
}));
export const decisionSchema = lazySchema(() => z.enum(DECISIONS));
export const decisionRecordSchema = lazySchema(() => z.object({
  repo: z.string(), number: z.number().int(), title: z.string(), decision: decisionSchema, at: z.number(), by: z.enum(["developer", "agent"]),
  duplicateOf: z.number().int().optional(), workspaceId: z.string().optional(),
  state: z.enum(["running", "done", "failed"]), reason: z.string().optional(), undone: z.number().optional(),
}));
export const triageViewSchema = lazySchema(() => z.object({
  repo: z.string().nullable(), repos: z.array(z.string()), queue: z.array(triageIssueSchema), decided: z.array(decisionRecordSchema),
  at: z.number().nullable(), reading: z.boolean(), error: z.string().nullable(), total: z.number().nullable(),
}));

/** Which decision a key press makes, or null (case-insensitive; modifiers never). */
export function decisionOfKey(e: { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean }): Decision | null {
  if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1) return null;
  const k = e.key.toUpperCase();
  return DECISION_ORDER.find(d => DECISION[d].key === k) ?? null;
}

/** The next issue to show after `number` is decided: the one below it, else the one above, else none. */
export function nextAfter(order: readonly number[], number: number, decided: ReadonlySet<number>): number | null {
  const i = order.indexOf(number);
  const open = (n: number) => n !== number && !decided.has(n);
  for (let j = i + 1; j < order.length; j++) if (open(order[j]!)) return order[j]!;
  for (let j = i - 1; j >= 0; j--) if (open(order[j]!)) return order[j]!;
  return null;
}

/** Undo is offered on a record that ran, wasn't undone, and is inside the window (the hand-off: nothing to send back). */
export const canUndo = (r: DecisionRecord, now: number) => !r.undone && r.state !== "running" && now - r.at < TRIAGE_UNDO_MS;

/**
 * Open issues that look like this one, for Duplicate of…'s list: most shared title words first (words of three
 * letters or more, any case), then newest. The issue itself never. Pure and cheap: the queue is at most a page.
 */
export function likelyDuplicates(issue: Pick<TriageIssue, "number" | "title">, others: readonly Pick<TriageIssue, "number" | "title" | "createdAt">[], max = 5) {
  const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !STOP.has(w)));
  const mine = words(issue.title);
  return others.filter(o => o.number !== issue.number)
    .map(o => ({ o, score: [...words(o.title)].filter(w => mine.has(w)).length }))
    // Confident only (Q324 review, 12-17: "Looks like" offered a v1 importer bug for a CSV export bug on one shared
    // word): at least LIKE_MIN_WORDS shared words, and they make LIKE_MIN_SHARE of the shorter title's words.
    .filter(x => x.score >= LIKE_MIN_WORDS && x.score / Math.max(1, Math.min(mine.size, words(x.o.title).size)) >= LIKE_MIN_SHARE)
    .sort((a, b) => b.score - a.score || b.o.createdAt - a.o.createdAt)
    .slice(0, max).map(x => x.o);
}
/** A look-alike shares at least this many title words with the issue… */
export const LIKE_MIN_WORDS = 2;
/** …and they are at least this share of the shorter title's words. */
export const LIKE_MIN_SHARE = 0.4;
const STOP = new Set(["the", "and", "for", "with", "when", "not", "from", "into", "this", "that", "are", "was", "does", "doesn", "can", "cannot", "don", "doesn", "isn", "won", "after", "before", "on", "off"]);

/** "#12" or "12" or an issue URL in this repository → 12; anything else null. */
export function issueNumberOf(input: string, repo: string): number | null {
  const s = input.trim();
  const bare = /^#?(\d{1,9})$/.exec(s);
  if (bare) return Number(bare[1]);
  const url = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/issues\/(\d{1,9})\b/.exec(s);
  return url && url[1]!.toLowerCase() === repo.toLowerCase() ? Number(url[2]) : null;
}

/** The toast and the row's word once a decision ran: "Closed #41 as a duplicate of #12". */
export function decisionLine(r: Pick<DecisionRecord, "number" | "decision" | "duplicateOf">): string {
  switch (r.decision) {
    case "mine": return `Assigned #${r.number} to you`;
    case "duplicate": return `Closed #${r.number} as a duplicate of #${r.duplicateOf}`;
    case "not_planned": return `Closed #${r.number} as not planned`;
    case "completed": return `Closed #${r.number} as done`;
    case "agent": return `Started a workspace for #${r.number}`;
  }
}

/** The keys sheet's lines for the Issues view, only the ones that work now. */
export function triageKeysSheet(o: { issue: boolean; undo: boolean }) {
  const walk = { title: "Move", keys: [{ key: "J / K", what: "Next or previous issue" }, { key: "↵ / O", what: "Open the issue" }, { key: "/", what: "Search" }] };
  const decide = { title: "Decide", keys: DECISION_ORDER.map(d => ({ key: DECISION[d].key, what: DECISION[d].label.replace("…", "") })) };
  const other = { title: "Other", keys: [...(o.undo ? [{ key: "U", what: "Undo the last decision" }] : []), { key: "S", what: "Show or hide these keys" }] };
  return o.issue ? [walk, decide, other] : [walk, other];
}
