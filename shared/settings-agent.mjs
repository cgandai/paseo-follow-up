import { SETTINGS_HINTS } from "./settings-hints.mjs";
import { SETTINGS_INDEX } from "./settings-index.mjs";
import { searchSettings, settingPath, withHints } from "./settings-search.mjs";

/**
 * Settings search for agents (find_action) and tests: the index with each hint's English (shared/settings-hints.mjs,
 * generated with the index). Plain JS so the stdio bridge can inline it (scripts/inline.mjs). The client never imports
 * this module: it reads hints through its translator (client/settings-hints.ts), so each help text ships once
 * (invariant 1137, `settings-help-text-ships-once`).
 */
export const ENGLISH_SETTINGS = withHints(SETTINGS_INDEX, (_ref, entry) => SETTINGS_HINTS[entry.id] ?? null);

/**
 * What find_action adds for a query: the settings it names, with where they live, so an agent can point the
 * developer at one or pick the tool that reads or changes it (each tool says which Settings screen it covers).
 * @param {string} query
 */
export function settingsForAgent(query, limit = 5) {
  return searchSettings(query, ENGLISH_SETTINGS, limit).map(h => ({ setting: `Settings → ${settingPath(h.entry)}`, ...(h.entry.hint ? { hint: h.entry.hint.length > 160 ? `${h.entry.hint.slice(0, 159)}…` : h.entry.hint } : {}) }));
}
