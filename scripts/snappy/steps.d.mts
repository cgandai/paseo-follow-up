/** Types for scripts/snappy/steps.mjs, for tests that import it: each surface's steps (label, act, done check). */
export type Surface = { surface: string; phone?: boolean; keep?: string[]; once?: string; open: (...args: never[]) => Promise<unknown>; steps: [string, ...unknown[]][] };
declare const steps: Surface[];
export default steps;
