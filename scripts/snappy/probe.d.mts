/** Types for scripts/snappy/probe.mjs, for tests that import it. The page is a Playwright Page (only what probe uses). */
export type ProbePage = { exposeBinding(name: string, fn: (...args: never[]) => unknown): Promise<unknown>; on(event: string, fn: (...args: never[]) => unknown): unknown; addInitScript(...args: unknown[]): Promise<unknown>; evaluate(...args: unknown[]): Promise<unknown>; waitForTimeout(ms: number): Promise<unknown> };
export type Measured = { label: string; first: number | null; firstText: string | null; done: number | null; doneError?: string; settled: number | null; changes: number; rpcs: { name: string; sentAt: number | null; rtt: number | null }[] };
export type Measure = (label: string, act: () => Promise<unknown>, o?: { done?: ((page: ProbePage, cap: number) => Promise<unknown>) | null; cap?: number }) => Promise<Measured>;
export function probe(page: ProbePage): Promise<Measure>;
