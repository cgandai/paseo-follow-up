import { readFile, readdir, stat, unlink } from "node:fs/promises";
import { writeFileAtomic } from "./atomic-write";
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
 * session doesn't have. A role change that lists tools the session lacks is said once per role (`missing`, `told`;
 * shared/turn-checks.mjs restartNoticeFor) by whichever comes first: a native tool result, a bridge result or the hook.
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
  const byRole = callableByRole(flags, native, blocked);
  // What a session opened now would have for each role, under the same tool policy: a restart can't add a blocked tool,
  // so the notice never promises one (restartNoticeFor).
  const fresh = flags.recovery ? null : callableByRole(openFlags({ recovery: false, root: true, overseer: flags.overseer, inbox: true, mainBrief: true, off: flags.off }), native, blocked);
  const missing: SessionToolsRecord["missing"] = {};
  if (fresh) for (const role of ROLES) if (role !== "recovery") missing[role] = (fresh[role] ?? []).filter(n => !(byRole[role] ?? []).includes(n));
  return { byRole, missing, told: [] };
}
function callableByRole(flags: SessionFlags, native: boolean, blocked: readonly string[] | "all"): SessionToolsRecord["byRole"] {
  const attached = new Set(attachableTools(flags).map(t => t[0]));
  const actions = new Set(actionTools.map(t => t[0] as string));
  const lookup = attached.has("run_action");
  const out: SessionToolsRecord["byRole"] = {};
  for (const role of ROLES) {
    const names = availableTools(flags, { role: role === "untracked" ? null : role, inbox: true }).map(t => t[0])
      .filter(n => !native || attached.has(n) || (lookup && actions.has(n)))
      .filter(n => blocked !== "all" && !blocked.includes(PREFIX + n) && !blocked.includes(n));
    out[role] = [...new Set(names)];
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
  if (native) await writeFileAtomic(join(hookState, SWEPT_NATIVE), JSON.stringify({ count: await sweptNativeCount(hookState) + native }), { mode: 0o600 }).catch(() => undefined);
  return removed;
}
/** How many native records the sweep removed so far (`hook-state/swept-native.json`); a name SESSION_FILE never matches. */
export const SWEPT_NATIVE = "swept-native.json";
export async function sweptNativeCount(hookState: string): Promise<number> {
  // A missing or unreadable file (a write cut short) reads as 0, never as an error setup's checks would show.
  const raw = await readFile(join(hookState, SWEPT_NATIVE), "utf8").then(t => { try { return JSON.parse(t) as { count?: unknown } | null; } catch { return null; } }, () => null);
  return typeof raw?.count === "number" && Number.isFinite(raw.count) && raw.count > 0 ? Math.floor(raw.count) : 0;
}
