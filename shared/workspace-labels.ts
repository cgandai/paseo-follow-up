import type { Tr } from "./i18n";
import { english } from "./i18n";

/**
 * Paseo's workspace labels (invariant `an-item-row-never-shows-workspace-labels`). A label describes the whole
 * workspace: a plugin or the developer puts it there, and it stays while anything in the workspace matches, whichever
 * agent that is. Drawn inside an ask's or an update's line it reads as that item's state, so item rows (Needs you,
 * Updates) leave labels out and the workspace's own row and header show them, each with this tip on hover.
 *
 * `source` names who set the label. Paseo's label catalog keeps only a name and a colour today, so callers pass none
 * and the tip says "Workspace label"; when Paseo records the setter, pass it and the tip names it.
 */
export function workspaceLabelTip(name: string, source: string | null = null, t: Tr = english): string {
  return source ? t("common.workspaceLabel.tipFrom", { name, source }) : t("common.workspaceLabel.tip", { name });
}

/** The screen-reader text for a run of labels: "Workspace labels: Deferred, Billing". */
export const workspaceLabelsSpoken = (labels: readonly string[], t: Tr = english): string => t("common.workspaceLabel.spoken", { labels: labels.join(", ") });
