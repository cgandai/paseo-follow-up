/** Types for scripts/snappy/keep.mjs, for tests that import it. */
export type Call = (name: string, input: never) => Promise<unknown>;
export type Seeded = { workspaces: { key: string; workspaceId: string }[] };
export type Snapshot = Record<string, { id: string; title: string; tracking: boolean; autoSends: boolean; important: boolean }>;
export function snapshotWorkspaces(call: Call, seeded: Seeded, keys: readonly string[]): Promise<Snapshot>;
export function restoreWorkspaces(call: Call, snapshot: Snapshot, keys: readonly string[]): Promise<string[]>;
