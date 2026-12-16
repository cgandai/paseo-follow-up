import { readFile, readdir, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { availableTools, attachableTools, PREFIX, type SessionFlags } from "./native-tools";
import { actionTools } from "./mcp.mjs";
import type { SessionToolsRecord } from "../shared/turn-checks.mjs";

/**
 * Invariant 921, checks-ask-only-for-tools-the-session-has. A session's Follow-up tools are fixed when it opens (what
 * session_open attached, less what Paseo's tool policy blocks), while the agent's role can change mid-session (a
 * contributor promoted to main, a main agent handing over), and so can the inbox and the Display switches. What each
 * role can call in this session is recorded at open (`hook-state/tools-<agent>.json`), and every turn-end check (the
 * worker's event, server/turn-end.ts, and the Stop hook, server/agent-hook.mjs) reads it: no check asks for a tool the
 * session doesn't have. A promotion's notice says which tools wait for the agent's next session (`restartLine`).
 */
export const sessionToolsPath = (agentId: string) => `hook-state/tools-${agentId}.json`;

const ROLES = ["main", "contributor", "recovery", "untracked"] as const;
type RecordRole = typeof ROLES[number];

/**
 * What each role can call in a session opened with these flags. `native`: the tools are attached (a role calls only
 * what is attached, or an action through run_action); the stdio bridge lists per call, so only the flags bound it.
 * `blocked`: the names Paseo's tool policy keeps from the session (shared/provider-support.ts blockedTools).
 */
export function sessionToolsRecord(flags: SessionFlags, native: boolean, blocked: readonly string[] | "all" = []): SessionToolsRecord {
  const attached = new Set(attachableTools(flags).map(t => t[0]));
  const actions = new Set(actionTools.map(t => t[0] as string));
  const lookup = attached.has("run_action");
  const out: SessionToolsRecord = { byRole: {} };
  for (const role of ROLES) {
    const names = availableTools(flags, { role: role === "untracked" ? null : role, inbox: true }).map(t => t[0])
      .filter(n => !native || attached.has(n) || (lookup && actions.has(n)))
      .filter(n => blocked !== "all" && !blocked.includes(PREFIX + n) && !blocked.includes(n));
    out.byRole[role] = [...new Set(names)];
  }
  return out;
}

/**
 * The tools a session lists as main when it may become main mid-session. A root agent that isn't the main agent when
 * its session opens (a contributor) still gets needs_you attached while the inbox is on, so a promotion needs no new
 * session; per call, its current role decides whether it may call it (availableTools), and its system prompt and Stop
 * hook keep FOLLOW_UP_BRIEF for the main agent only.
 */
export function openFlags(o: { recovery: boolean; root: boolean; overseer: boolean; inbox: boolean; mainBrief: boolean; off?: string[] }): SessionFlags {
  return { recovery: o.recovery, brief: !o.recovery && (o.mainBrief || (o.root && o.inbox)), root: o.root && !o.recovery, overseer: o.overseer && !o.recovery, off: o.off };
}

/** The tools a role lists that this session doesn't have, when its record says so (null record: nothing to say). */
export function missingForRole(record: SessionToolsRecord | null, role: RecordRole, expected: readonly string[]): string[] {
  const has = record?.byRole?.[role];
  if (!Array.isArray(has)) return [];
  return expected.filter(n => !has.includes(n));
}

/** The plain line a session gets when its new role lists tools it wasn't opened with. */
export function restartLine(missing: readonly string[], native = true): string | null {
  if (!missing.length) return null;
  const names = missing.map(n => (native ? PREFIX : "") + n).join(", ");
  return `This session opened before that change, so it doesn't have ${names}: don't try to call ${missing.length > 1 ? "them" : "it"}, and Follow-up won't ask you to. ${missing.length > 1 ? "They arrive" : "It arrives"} with your next session (a restart or reload of this agent).`;
}

/**
 * The line a role change's notice carries (index.server.ts changedLead): the tools the agent's role lists now that its
 * session wasn't opened with, said plainly; null when it has them all or its tools weren't recorded.
 */
export function restartNotice(record: SessionToolsRecord | null, live: { role: "main" | "contributor" | "recovery" | null; inbox: boolean; off?: string[] }): string | null {
  if (live.role === "recovery") return null;
  const role: RecordRole = live.role ?? "untracked";
  const fresh = sessionToolsRecord(openFlags({ recovery: false, root: true, overseer: false, inbox: live.inbox, mainBrief: live.inbox, off: live.off }), true);
  return restartLine(missingForRole(record, role, fresh.byRole[role] ?? []));
}

/** The per-session records session_open writes for an agent (which worker attached its tools; what each role can call). */
export const SESSION_FILE = /^(?:native|tools)-([\w-]+)\.json$/;
/** A record younger than this is kept even for an agent Paseo doesn't list yet (an agent's first session: invariant 118). */
export const SESSION_FILE_TTL_MS = 24 * 60 * 60_000;
/**
 * Removes the session records of agents Paseo no longer lists as live (archived or deleted), once they are older than
 * a day; a session that opens again writes its record anew. `listed` null (the list couldn't be read): nothing is
 * removed (invariant 7). Returns the names removed.
 */
export async function sweepSessionFiles(hookState: string, listed: ReadonlySet<string> | null, now = Date.now()): Promise<string[]> {
  if (!listed) return [];
  const names = await readdir(hookState).catch(() => [] as string[]);
  const removed: string[] = [];
  for (const name of names) {
    const id = SESSION_FILE.exec(name)?.[1];
    if (!id || listed.has(id)) continue;
    const path = join(hookState, name);
    const info = await stat(path).catch(() => null);
    if (!info || now - info.mtimeMs < SESSION_FILE_TTL_MS) continue;
    if (await unlink(path).then(() => true, () => false)) removed.push(name);
  }
  // Setup's "Seen on N agents so far" counts native records (server/onboarding.ts nativeAgentCount): the agents swept
  // here still count, so the sweep never lowers it.
  const native = removed.filter(n => n.startsWith("native-")).length;
  if (native) await writeFile(join(hookState, SWEPT_NATIVE), JSON.stringify({ count: await sweptNativeCount(hookState) + native }), { mode: 0o600 }).catch(() => undefined);
  return removed;
}
/** How many native records the sweep removed so far (`hook-state/swept-native.json`); a name SESSION_FILE never matches. */
export const SWEPT_NATIVE = "swept-native.json";
export async function sweptNativeCount(hookState: string): Promise<number> {
  const raw = await readFile(join(hookState, SWEPT_NATIVE), "utf8").then(t => JSON.parse(t) as { count?: unknown }, () => null);
  return typeof raw?.count === "number" && Number.isFinite(raw.count) && raw.count > 0 ? Math.floor(raw.count) : 0;
}
