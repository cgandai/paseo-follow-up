import { finishedTask } from "./finished";
import type { Obligation, Workspace } from "./model";
import { BAND_NOTES, handoffLine, ownerLine } from "./agent-text.mjs";

/**
 * Coordination (docs/coordination.md): sizing advice for a main agent's open tasks, and quiet hand-offs. Pure; the
 * worker, scopes.json and the agent hook read it. The sizes are data here, never a screen (no new terms in the UI).
 */
export const COORDINATION = {
  /** Open tasks from which a band starts. Solo (1-2) says nothing: doing the work yourself is the default. */
  bands: { team: 3, coordinators: 6 },
  /** How long a handed-off task may sit unchanged with its owner not running before the main agent hears of it. */
  handoffQuietMinutes: 30,
} as const;

export type Band = "solo" | "team" | "coordinators";
const RANK: Record<Band, number> = { solo: 0, team: 1, coordinators: 2 };

/** The open (unfinished) tasks of a workspace. */
export const openTasks = (w: Pick<Workspace, "obligations">): Obligation[] => w.obligations.filter(o => !finishedTask(o));

export function bandOf(open: number): Band {
  return open >= COORDINATION.bands.coordinators ? "coordinators" : open >= COORDINATION.bands.team ? "team" : "solo";
}

/**
 * The note for a write that moved the open-task count from `before` to `after`: only a move up into Team or
 * Coordinators says anything, once (coordination-tips-say-it-once). A move down, or within a band, says nothing.
 */
export function bandNote(before: number, after: number): string | null {
  const from = bandOf(before), to = bandOf(after);
  if (RANK[to] <= RANK[from] || to === "solo") return null;
  return BAND_NOTES[to];
}

/** A title of at most 60 characters, cut at a word (the due line's rule). */
export const shortTitle = (title: string) => title.length <= 60 ? title : `${title.slice(0, 59).replace(/\s+\S*$/, "")}…`;

/** A task handed to another agent: open, not blocked on the developer, its recorded agent isn't the main agent. */
export function handedOff(w: Pick<Workspace, "mainAgentId">, o: Obligation): o is Obligation & { workingAgentId: string } {
  return !finishedTask(o) && o.status !== "blocked" && !!o.workingAgentId && o.workingAgentId !== w.mainAgentId;
}

export type OwnedTask = { workspaceId: string; id: string; updatedAt: string | null; line: string };
/**
 * Every handed-off task by its owner, for scopes.json's `owners` (any agent, in any workspace): the hook says
 * `ownerLine` to an owner that ends a turn which did work without updating the task or messaging another agent.
 */
export function ownedByAgent(workspaces: readonly Workspace[]): Record<string, OwnedTask[]> {
  const out: Record<string, OwnedTask[]> = {};
  for (const w of workspaces) {
    if (!w.enable_tracking || w.archived) continue;
    for (const o of w.obligations) {
      if (!handedOff(w, o)) continue;
      (out[o.workingAgentId] ??= []).push({ workspaceId: w.id, id: o.id, updatedAt: o.updatedAt ?? null, line: ownerLine(o.id.slice(0, 8), shortTitle(o.title)) });
    }
  }
  return out;
}

/**
 * The main agent's quiet hand-off entries, in the due list's shape (shared/task-due.ts DueEntry), so the Stop hook's
 * pickNudges caps them like any due task (at most 3 a turn, each twice, once a day): a handed-off task whose owner
 * isn't running (idle, closed, archived) and which nobody updated for `handoffQuietMinutes`. A task without
 * `updatedAt` (written before 2.9) or whose owner's state isn't known says nothing: no guess.
 */
export function quietHandoffs(w: Workspace): Array<{ id: string; key: string; revision: number; dueAt: string; line: string }> {
  const minutes = COORDINATION.handoffQuietMinutes;
  const out = [];
  for (const o of w.obligations) {
    if (!handedOff(w, o) || !o.updatedAt) continue;
    const live = w.taskAgents?.[o.workingAgentId];
    if (!live || live.state === "working") continue;
    const dueAt = new Date(Date.parse(o.updatedAt) + minutes * 60_000).toISOString();
    out.push({ id: o.id, key: `handoff:${o.workingAgentId}:${o.updatedAt}`, revision: o.revision, dueAt, line: handoffLine(o.id.slice(0, 8), shortTitle(o.title), live.title ?? "its agent", live.state, minutes) });
  }
  return out;
}

/**
 * The main agent's load (docs/coordination.md, section 3; invariant `the-main-agents-load-is-counted`): its turns started
 * in the last hour by what started them, from the inbox's own classification of each turn start (no read of its own).
 * The developer: their message (or a decision they clicked). Agents: another agent's message or a child's report.
 * Follow-up: its batch, recovery, hook continuation, an Assistant forward or a scheduled start. Other: anything else
 * (Paseo's system prompts, a session continuation, a deferred message, a start nobody can name).
 */
/** Turns per agent kept for the window; a busier hour counts the newest (the inbox row's bound too). */
export const LOAD_TURNS_MAX = 200;
export const LOAD = {
  windowMs: 3_600_000,
  cap: LOAD_TURNS_MAX,
  /** Agent-started turns an hour from which the advice and the developer's phrase speak (agents.json can change it). */
  agentMessagesPerHour: 12,
} as const;
export const LOAD_SOURCES = ["developer", "agents", "followUp", "other"] as const;
export type LoadSource = typeof LOAD_SOURCES[number];
export type LoadCounts = Record<LoadSource, number> & { total: number };

/** The inbox classifier's sender (server/inbox-classifier.ts) as a load source. */
export function loadSource(sender: string): LoadSource {
  return sender === "tom" ? "developer" : sender === "agent" ? "agents" : sender === "follow-up" || sender === "schedule" ? "followUp" : "other";
}
/** Counts of turn starts (`[at, source]`) within the window ending `now`. */
export function loadCounts(turns: readonly (readonly [number, LoadSource])[], now: number): LoadCounts {
  const out: LoadCounts = { developer: 0, agents: 0, followUp: 0, other: 0, total: 0 };
  for (const [at, source] of turns) if (now - at < LOAD.windowMs && at <= now) { out[source]++; out.total++; }
  return out;
}
/** The developer's phrase on the main agent's line, only at or above the threshold: "20 messages in the last hour · 14 from agents". */
export function loadPhrase(counts: Pick<LoadCounts, "agents" | "total"> | null, threshold: number): string | null {
  if (!counts || counts.agents < threshold) return null;
  return `${counts.total} messages in the last hour · ${counts.agents} from agents`;
}
/** Hand-offs waiting: open tasks of the workspace whose owner isn't the main agent. */
export const handoffsWaiting = (w: Workspace): number => w.obligations.filter(o => handedOff(w, o)).length;
