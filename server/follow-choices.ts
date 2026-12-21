import type { State } from "../shared/model";
import { turnAutoSendOn } from "../shared/settings";
import { startsWithAutoSend } from "./discovery";

export type FollowChange = { workspaceId: string; follow?: boolean; enable_auto_sends?: boolean };

/**
 * One set-follow-settings write's workspace choices (a-click-draws-in-its-frame): applied in the store's commit, so the
 * reply already holds what the developer chose and nothing later can apply a default over it.
 * - Follow on: tracking starts here, with the default Auto-send applied once (startsWithAutoSend), before any discovery;
 *   activation only fills in what discovery knows, in the background, and never applies the default again.
 * - Each Follow choice takes a token (`choose`, the engine's per-workspace counter) inside this commit, so commit order
 *   decides which choice is newest; an activation carrying an older token stands down (engine.activate `choice`).
 * - An explicit Auto-send in the same change lands after the follow, over the default.
 * - An archived or missing workspace is skipped (only the one-workspace write says why), and nothing activates it.
 * Returns the Follow-on choices to activate, with their tokens.
 */
export function applyFollowChoices(state: State, changes: readonly FollowChange[], now: number, choose: (workspaceId: string) => number): { workspaceId: string; choice: number }[] {
  const activate: { workspaceId: string; choice: number }[] = [];
  for (const change of changes) {
    const w = state.workspaces.find(w => w.id === change.workspaceId && !w.archived);
    if (!w) { if (changes.length === 1) throw new Error("This workspace is no longer available. Refresh settings."); continue; }
    if (change.follow === false) { state.workspaceOptOuts = [...new Set([...state.workspaceOptOuts ?? [], w.id])]; w.enable_tracking = false; choose(w.id); }
    if (change.follow === true) {
      state.workspaceOptOuts = (state.workspaceOptOuts ?? []).filter(id => id !== w.id);
      if (!w.enable_tracking) { if (startsWithAutoSend(state, w)) turnAutoSendOn(w, now); else w.enable_auto_sends = false; w.enable_tracking = true; }
      activate.push({ workspaceId: w.id, choice: choose(w.id) });
    }
    if (change.enable_auto_sends !== undefined) {
      if (change.enable_auto_sends) turnAutoSendOn(w, now); else w.enable_auto_sends = false;
      // An explicit choice replaces the migration's parking.
      if (state.autoSendsParked) { state.autoSendsParked = state.autoSendsParked.filter(id => id !== w.id); if (!state.autoSendsParked.length) delete state.autoSendsParked; }
    }
  }
  return activate;
}
