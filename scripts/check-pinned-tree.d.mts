// Types for scripts/check-pinned-tree.mjs (the packed tarball pins its runtime tree).
import type { Lockfile } from "./shrinkwrap.mjs";
export function pinProblems(dir: string, lock?: Lockfile): string[];
