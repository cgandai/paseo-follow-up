// Types for shared/settings-agent.mjs (plain JS: scripts/build.mjs inlines it into the stdio bridge for find_action).
import type { SettingEntry } from "./settings-search.mjs";
/** The settings index with each hint's English. Agents and tests only; the client never imports it. */
export const ENGLISH_SETTINGS: readonly SettingEntry[];
export function settingsForAgent(query: string, limit?: number): { setting: string; hint?: string }[];
