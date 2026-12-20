import { useMemo } from "react";
import { View } from "react-native";
import { AlertAction } from "./alert-press";
import { Button, text, type Theme } from "./kit";
import { Text } from "./text";
import { resyncLists } from "./live-copies";
import { alertsOnCards, cardAlert } from "../shared/attention";
import { alertId } from "../shared/alerts";
import type { ListWorkspace } from "../shared/list";

/**
 * one-request-one-item: another plugin's item about a blocked task's ask (`alertsOnCards`, shared/attention.ts) is that
 * task's card, so the card draws the plugin's own button (its link, its one input) under the ask, beside the card's
 * Done. Every surface that draws a question (QuestionBody) shows it; the plugin's row never shows on its own. Words
 * are the plugin's; a failed press says why until the plugin sends the item again.
 */
export function CardAlert({ workspace: w, questionId, theme, compact, now = Date.now(), inline = false }: { workspace: ListWorkspace; questionId: string; theme: Theme; compact: boolean; now?: number;
  /** Drawn inside the card's own button row (a Done card): just the button, Done goes beside it. */
  inline?: boolean }) {
  const a = useMemo(() => alertsOnCards(w, now).get(questionId) ?? null, [w, questionId, now]);
  if (!a?.action) return null;
  const shown = cardAlert(a);
  const t = text(theme.colors, compact);
  const action = <AlertAction theme={theme} compact={compact} id={alertId(a)} action={{ label: a.action.label, opens: a.action.opens, field: a.action.field ?? undefined }} workspaceId={w.id}
    after={reply => { if (reply.gone) resyncLists(); }}
    button={(press, busy, shape) => <Button theme={theme} compact={compact} kind="primary" icon={shape.link ? "ExternalLink" : undefined} title={shape.label} accessibilityLabel={`${shape.label}: ${a.title}`} loading={busy} disabled={busy} onPress={press} />} />;
  if (inline) return <>{action}{!!shown.failed && <Text accessibilityRole="alert" style={[t.meta, { color: theme.colors.statusWarning, flexBasis: "100%" }]}>{shown.failed}</Text>}</>;
  return <View testID="follow-up-card-alert" style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
    {action}
    {!!shown.failed && <Text accessibilityRole="alert" style={[t.meta, { color: theme.colors.statusWarning, flexShrink: 1 }]}>{shown.failed}</Text>}
  </View>;
}
