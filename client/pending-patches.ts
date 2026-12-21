import type { PendingPatch, Settle } from "../shared/optimistic-patches";
import { CONFIRMED_KEEP_MS } from "./pending-removals";

/**
 * The developer's workspace patches in flight (a-click-draws-in-its-frame, invariant 1143): Mark important, Later and
 * Bring back on a workspace, Make main agent, Resume, Stop following, Auto-send, and on Paseo's own row Pin and the
 * name. Every surface reads its workspaces through `withPendingPatches` (shared/optimistic-patches.ts), applied by the
 * live store and useWorkspace beside the removals and answers, so the click's own frame draws the result. A reply
 * confirms the patch (kept until the server's copy shows it, at most CONFIRMED_KEEP_MS); a refusal drops it, so the
 * row is as the server has it and the toast says why. Memory only, like the removals.
 */
export type Patching = { confirm(): void; drop(): void };

let entries: Readonly<Record<string, PendingPatch>> = {};
const listeners = new Set<() => void>();
const commit = (next: Record<string, PendingPatch>) => { entries = next; for (const l of listeners) l(); };
const without = (k: string) => { if (!(k in entries)) return; const { [k]: _, ...rest } = entries; commit(rest); };

/**
 * Draw it now, before the request. A later patch of the same key replaces it, so an older request's reply or refusal
 * never touches the newer one. `on`: PASEO for Paseo's own row; `agents`: Stop following's (shared/optimistic-patches.ts).
 */
export function patchNow(workspaceId: string, key: string, set: Record<string, unknown>, settle?: Settle, on = "", agents?: readonly string[]): Patching {
  const k = `${on}${workspaceId}/${key}`;
  const e: PendingPatch = { at: Date.now(), set, settle, agents };
  commit({ ...entries, [k]: e });
  return {
    confirm() {
      if (entries[k] !== e) return;
      const c = { ...e, confirmed: true };
      commit({ ...entries, [k]: c });
      const t = setTimeout(() => { if (entries[k] === c) without(k); }, CONFIRMED_KEEP_MS) as { unref?: () => void }; t.unref?.();
    },
    drop() { if (entries[k] === e) without(k); },
  };
}
/** The server's copy shows these: nothing left to draw over it. */
export function settlePatches(keys: readonly string[]): void {
  const gone = keys.filter(k => k in entries); if (!gone.length) return;
  commit(Object.fromEntries(Object.entries(entries).filter(([k]) => !gone.includes(k))));
}
export const pendingPatches = () => entries;
export function subscribePendingPatches(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
