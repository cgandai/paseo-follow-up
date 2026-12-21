import { hashKey, type MutationOptions, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { errorText } from "../shared/errors";

export type SettingSpec<D, I, R> = {
  queryKey: QueryKey;
  write: (input: I) => Promise<R>;
  /** The cached copy as it will be once the write lands. */
  apply: (data: D, input: I) => D;
  /** false when the write answers with something other than the cached copy: the copy is read again instead. */
  reply?: boolean;
  onSuccess?: (value: R, input: I) => void;
  onError?: (error: unknown, input: I) => void;
};

/** The writes out on one cached copy: shared by every hook on that cache and key, so a remount keeps the order. */
type Coordination = { out: number; latest: number; reconcile: boolean };
const coordination = new WeakMap<QueryClient, Map<string, Coordination>>();
function coordinationOf(cache: QueryClient, queryKey: QueryKey): Coordination {
  let byKey = coordination.get(cache); if (!byKey) coordination.set(cache, byKey = new Map());
  const k = hashKey(queryKey); let c = byKey.get(k); if (!c) byKey.set(k, c = { out: 0, latest: 0, reconcile: false });
  return c;
}

/**
 * a-click-draws-in-its-frame (invariant 1143) for a setting: the control shows the new value in the click's frame.
 * `apply` writes the change into the cached copy before the request, so a switch or a select never waits on the round
 * trip, and it is never disabled while one is out. Only the newest write's reply becomes the copy, so an older reply,
 * in whatever order it lands, never undoes a later choice. Writes that overlapped, or a refusal, read the server's copy
 * again once none is out (never sooner: a read then could land before another write commits), so the control ends on
 * what the server holds (invariant 1070's rule: reconcile, never guess). The order lives with the cache and key, not
 * the hook, so a remount mid-write keeps it.
 */
export function settingMutation<D, I, R>(cache: QueryClient, say: (text: string) => void, spec: SettingSpec<D, I, R>): MutationOptions<R, unknown, I, { seq: number }> {
  const { queryKey, write, apply, reply = true } = spec;
  const c = coordinationOf(cache, queryKey);
  return {
    mutationFn: (input: I) => write(input),
    onMutate: async (input: I) => {
      const seq = ++c.latest;
      if (++c.out > 1) c.reconcile = true;
      await cache.cancelQueries({ queryKey });
      const now = cache.getQueryData<D>(queryKey);
      if (now !== undefined) cache.setQueryData<D>(queryKey, apply(now, input));
      return { seq };
    },
    onSuccess: (value, input, context) => {
      if (context?.seq === c.latest) { if (reply) cache.setQueryData(queryKey, value); else c.reconcile = true; }
      spec.onSuccess?.(value, input);
    },
    onError: (error, input) => { say(errorText(error)); c.reconcile = true; spec.onError?.(error, input); },
    onSettled: () => {
      c.out = Math.max(0, c.out - 1);
      if (c.out === 0 && c.reconcile) { c.reconcile = false; void cache.invalidateQueries({ queryKey }); }
    },
  };
}
