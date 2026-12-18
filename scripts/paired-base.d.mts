/** Types for scripts/paired-base.mjs. */
export function resolvePairedBase(opts?: { env?: Record<string, string | undefined>; cwd?: string }): Promise<{ head: string; base: string | null; from: string; error: string | null }>;
