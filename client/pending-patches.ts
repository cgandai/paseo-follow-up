import type { PendingPatch, Settle } from "../shared/optimistic-patches";
import { pageStore } from "./pending-removals";

/**
 * The developer's workspace patches in flight (a-click-draws-in-its-frame, invariant 1143): Mark important, Later and
 * Bring back on a workspace, Make main agent, Resume, Stop following, Auto-send, and on Paseo's own row Pin and the
 * name. Every surface reads its workspaces through `withPendingPatches` (shared/optimistic-patches.ts), applied by the
 * live store and useWorkspace beside the removals and answers, so the click's own frame draws the result. A reply
 * confirms the patch (kept until the server's copy shows it, at most CONFIRMED_KEEP_MS); a refusal drops it, so the
 * row is as the server has it and the toast says why. Memory only, like the removals.
 */
export type Patching = { confirm(): void; drop(): void };

/** The page's, as the removals': every host's copy of Follow-up shares it. */
const store = pageStore<PendingPatch>("pending-patches");

/**
 * Draw it now, before the request. A later patch of the same key replaces it, so an older request's reply or refusal
 * never touches the newer one. `on`: PASEO for Paseo's own row; `agents`: Stop following's (shared/optimistic-patches.ts).
 */
export function patchNow(workspaceId: string, key: string, set: Record<string, unknown>, settle?: Settle, on = "", agents?: readonly string[]): Patching {
  const k = `${on}${workspaceId}/${key}`;
  const e: PendingPatch = { at: Date.now(), set, settle, agents };
  store.set(k, e);
  return { confirm() { if (store.all()[k] === e) store.confirm(k); }, drop() { if (store.all()[k] === e) store.settle([k]); } };
}
/** The server's copy shows these: nothing left to draw over it. */
export const settlePatches = store.settle;
export const pendingPatches = store.all;
export const subscribePendingPatches = store.subscribe;
