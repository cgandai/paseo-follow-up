import { useMemo } from "react";
import { View } from "react-native";
import { AlertAction } from "./alert-press";
import { Button, text, type Theme } from "./kit";
import { Text } from "./text";
import { RichText } from "./rich-text";
import { resyncLists } from "./live-copies";
import { alertsOnCards } from "../shared/attention";
import { alertFailed, alertId, type Alert } from "../shared/alerts";
import type { ListWorkspace } from "../shared/list";

/**
 * one-request-one-item: other plugins' items about a blocked task's ask (`alertsOnCards`, shared/attention.ts) are that
 * task's card, so the card draws each plugin's own words (its instructions) and button (its link, its one input) under
 * the ask, beside the card's Done. Every surface that draws a question (QuestionBody) shows them; the plugin's row
 * never shows on its own. Words are the plugin's; a failed press says why until the plugin sends the item again.
 *
 * `part`: "all" draws the words, the buttons and any failure; a Done card splits them, "notes" (the words and failures)
 * above its button row and "buttons" inside that row, beside Done.
 */
export function CardAlert({ workspace: w, questionId, theme, compact, now = Date.now(), part = "all", after, disabled }: { workspace: ListWorkspace; questionId: string; theme: Theme; compact: boolean; now?: number;
  part?: "all" | "notes" | "buttons";
  /** After a press (the Needs-you row refreshes its list); `disabled` while the row is busy. */ after?: () => void; disabled?: boolean }) {
  const alerts = useMemo(() => alertsOnCards(w, now).get(questionId) ?? [], [w, questionId, now]);
  if (!alerts.length) return null;
  const t = text(theme.colors, compact);
  // Keyed by the alert's identity, so a field one item typed into never carries over to another that takes its place.
  const button = (a: Alert) => a.action && <AlertAction key={alertId(a)} theme={theme} compact={compact} id={alertId(a)} action={{ label: a.action.label, opens: a.action.opens, field: a.action.field ?? undefined }} workspaceId={w.id}
    after={reply => { if (reply.gone) resyncLists(); after?.(); }}
    button={(press, busy, shape) => <Button theme={theme} compact={compact} kind="primary" icon={shape.link ? "ExternalLink" : undefined} title={shape.label} accessibilityLabel={`${shape.label}: ${a.title}`} loading={busy} disabled={busy || disabled} onPress={press} />} />;
  const notes = (a: Alert) => <View key={`note:${alertId(a)}`} style={{ gap: 2 }}>
    {!!a.detail?.trim() && <RichText linkColor={theme.colors.foreground} style={t.meta}>{a.detail}</RichText>}
    {!!a.failed && <Text accessibilityRole="alert" style={[t.meta, { color: theme.colors.statusWarning }]}>{alertFailed(a)}</Text>}
  </View>;
  if (part === "buttons") return <>{alerts.map(button)}</>;
  const said = alerts.filter(a => a.detail?.trim() || a.failed);
  const pressable = part === "all" ? alerts.filter(a => a.action) : [];
  if (!said.length && !pressable.length) return null;
  return <View testID="follow-up-card-alert" style={{ gap: 6 }}>
    {said.map(notes)}
    {!!pressable.length && <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>{pressable.map(button)}</View>}
  </View>;
}
