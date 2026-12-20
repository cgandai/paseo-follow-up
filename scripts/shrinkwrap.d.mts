// Types for scripts/shrinkwrap.mjs (the runtime lockfile prepack writes).
export interface LockEntry {
  version?: string; resolved?: string; integrity?: string; license?: string; link?: boolean; dev?: boolean; devOptional?: boolean;
  dependencies?: Record<string, string>; optionalDependencies?: Record<string, string>; devDependencies?: Record<string, string>;
  [key: string]: unknown;
}
export interface Lockfile { name?: string; version?: string; lockfileVersion?: number; requires?: boolean; packages: Record<string, LockEntry> }
export interface PackageJson { name: string; version: string; license?: string; dependencies?: Record<string, string> }
export const SHRINKWRAP: "npm-shrinkwrap.json";
export function runtimeClosure(lock: Lockfile, pkg: PackageJson): string[];
export function productionShrinkwrap(lock: Lockfile, pkg: PackageJson): Lockfile & { lockfileVersion: 3; packages: Record<string, LockEntry> };
