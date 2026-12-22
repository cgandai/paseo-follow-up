import type { PendingRemoval, Restore } from "../shared/optimistic-removals";

/**
 * What the developer removed that the client's copy may still show (every-remove-is-instant, invariant 202). Every
 * surface reads its workspaces through this store's overlay (`withPendingRemovals`, applied by the live store and
 * useWorkspace beside the answers in flight), so a removed card or a dismissed Needs-you item is gone everywhere on the
 * click. A reply confirms it (kept until the client's copy shows it gone, so nothing flickers back, at most
 * `CONFIRMED_KEEP_MS`); a refusal drops it, so the item is back and the caller's toast says why. Memory only: a reload
 * reads the server's copy, which has the removal or doesn't. Undo uses the same entries (`restoreNow`): back on the
 * click, confirmed by the reply; a refused Undo drops it, so the client's copy (without the item) shows.
 */
export const CONFIRMED_KEEP_MS = 30_000;

/**
 * A store on the page, not this module's: every host's copy of Follow-up is its own module (Paseo evaluates each host's
 * bundle apart, client/one-shot.ts), and the fleet's merged lists draw every host's rows. An archive another host's copy
 * saw start (Paseo's own Archive there) hides the row in the merged model too (an-archive-hides-the-row-at-once).
 */
export function pageStore<T>(name: string) {
  type Entries = Readonly<Record<string, T>>;
  type Page = { entries: Entries; listeners: Set<() => void> };
  const page: Page = ((globalThis as Record<symbol, unknown>)[Symbol.for(`paseo-follow-up.${name}`)] ??= { entries: {}, listeners: new Set() }) as Page;
  const commit = (next: Entries) => { page.entries = next; for (const l of [...page.listeners]) l(); };
  return {
    all: () => page.entries,
    set(k: string, e: T) { commit({ ...page.entries, [k]: e }); },
    /** The server's copy no longer needs these. */
    settle(keys: readonly string[]) { if (keys.some(k => k in page.entries)) commit(Object.fromEntries(Object.entries(page.entries).filter(([k]) => !keys.includes(k)))); },
    /** The reply confirmed it: kept until settled, at most CONFIRMED_KEEP_MS. */
    confirm(k: string) {
      const c = { ...page.entries[k]!, confirmed: true };
      this.set(k, c);
      const t = setTimeout(() => { if (page.entries[k] === c) this.settle([k]); }, CONFIRMED_KEEP_MS) as { unref?: () => void }; t.unref?.();
    },
    subscribe(listener: () => void) { page.listeners.add(listener); return () => { page.listeners.delete(listener); }; },
  };
}
const store = pageStore<PendingRemoval>("pending-removals");
export const removalStoreKey = (workspaceId: string, what: string) => `${workspaceId}/${what}`;

/** Hide it now, before the request: the click's frame draws without it. */
export function hideNow(workspaceId: string, what: string): void { store.set(removalStoreKey(workspaceId, what), { at: Date.now() }); }
/** Undo: show it again now, before the request (`restore` draws it if the client's copy no longer has it). */
export function restoreNow(workspaceId: string, what: string, restore: Restore = {}): void { store.set(removalStoreKey(workspaceId, what), { at: Date.now(), restore }); }
/** The server has it removed (or, for an Undo, back): keep hiding until its copy shows that (settleRemovals), at most CONFIRMED_KEEP_MS. */
export function confirmRemoval(workspaceId: string, what: string): void { const k = removalStoreKey(workspaceId, what); if (k in store.all()) store.confirm(k); }
/** Refused, or Undo: it shows again as the client's copy has it. */
export function dropRemoval(workspaceId: string, what: string): void { store.settle([removalStoreKey(workspaceId, what)]); }
/** The server's copy no longer shows these: nothing left to hide. */
export const settleRemovals = store.settle;
export const pendingRemovals = store.all;
export const subscribePendingRemovals = store.subscribe;
