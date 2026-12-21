import type { MutationOptions, QueryClient, QueryKey } from "@tanstack/react-query";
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

/**
 * a-click-draws-in-its-frame (invariant 1143) for a setting: the control shows the new value in the click's frame.
 * `apply` writes the change into the cached copy before the request, so a switch or a select never waits on the round
 * trip, and it is never disabled while one is out. The reply becomes the copy only once no other change to the same
 * copy is still out, so a quick second flip is never undone by the first's reply. A refusal says why and reads the
 * server's copy again, so the control lands on what the server holds (invariant 1070's rule: reconcile, never guess).
 */
export function settingMutation<D, I, R>(cache: QueryClient, say: (text: string) => void, out: { current: number }, spec: SettingSpec<D, I, R>): MutationOptions<R, unknown, I> {
  const { queryKey, write, apply, reply = true } = spec;
  return {
    mutationFn: (input: I) => write(input),
    onMutate: async (input: I) => {
      out.current++;
      await cache.cancelQueries({ queryKey });
      const now = cache.getQueryData<D>(queryKey);
      if (now !== undefined) cache.setQueryData<D>(queryKey, apply(now, input));
    },
    onSuccess: (value, input) => {
      if (out.current === 1) { if (reply) cache.setQueryData(queryKey, value); else void cache.invalidateQueries({ queryKey }); }
      spec.onSuccess?.(value, input);
    },
    onError: (error, input) => { say(errorText(error)); void cache.invalidateQueries({ queryKey }); spec.onError?.(error, input); },
    onSettled: () => { out.current = Math.max(0, out.current - 1); },
  };
}

