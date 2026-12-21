// Types for scripts/settings-index.mjs.
import type { IndexEntry } from "../shared/settings-search.mjs";
export const OUT: string;
export const HINTS_OUT: string;
export const UNREAD_OK: Record<string, string | { label: string; hintKey: string } | { section: string; hintKey?: string }>;
export const TABLES: readonly { file: string; table: string; label: string; hint: string; drawnBy: string; section: string; options: string[] }[];
/** A built entry: the index's fields and its hint's English (the agent's copy, HINTS_OUT). */
export type BuiltEntry = IndexEntry & { hint: string | null };
export type BuiltIndex = {
  entries: BuiltEntry[]; unread: { at: string; what: string }[];
  /** Hints whose words live outside shared/text/ (a literal in a screen, a constant): the build's test refuses them. */
  loose: { id: string; at: string; hint: string }[];
  categories: { id: string; title: string }[];
};
export function buildSettingsIndex(root?: string): BuiltIndex;
export function renderSettingsIndex(built: Pick<BuiltIndex, "entries" | "categories">): string;
export function renderSettingsHints(built: Pick<BuiltIndex, "entries">): string;
