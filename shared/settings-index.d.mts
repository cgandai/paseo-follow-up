// Types for shared/settings-index.mjs, which scripts/settings-index.mjs builds (not committed).
import type { IndexEntry } from "./settings-search.mjs";
export const SETTINGS_INDEX_CATEGORIES: readonly { id: string; title: string }[];
/** Each entry names where its hint lives (`hintRef`), never the words (invariant 1137): read them with withHints. */
export const SETTINGS_INDEX: readonly IndexEntry[];
