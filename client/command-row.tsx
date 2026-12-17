// An Action's command (`ask-to-run-shows-the-command`, invariant 1001): the one line verbatim in monospace, Copy, and
// Open in terminal where the workspace's host can open terminals. One component, drawn by the brief's body and the
// question body, so Home, the side panel, the pill above the composer, the chat card and phones all show the same row.
import { useRef, useState } from "react";
import { Platform, View } from "react-native";
import { usePaseo, useTerminals } from "@getpaseo/plugin/client";
import { copyText } from "@getpaseo/plugin/client/ui";
import { Pressable, Text } from "./text";
import { Button, type Theme } from "./kit";
import { useText } from "./i18n";
import { notice } from "./toast-store";
import { hostIdFor, ownerPaseoFor } from "./fleet";
import { notedHost } from "./last-known";
import { CardBoundary } from "./card-boundary";
import { canOpenTerminal, knownTerminal, openInTerminal, type TerminalApi, type TerminalRef } from "../shared/terminal-command";

const mono = () => (Platform.OS === "ios" ? "Menlo" : "ui-monospace, SFMono-Regular, Menlo, monospace");

/**
 * Paseo's app keeps its list of terminals only while a surface subscribes to it, and opens a tab only for a terminal
 * on that list, found by the list's own ref. Mounted while Open in terminal runs: it keeps the list live and hands it
 * to the focus, which takes the new terminal's ref from it (shared/terminal-command.ts knownTerminal).
 */
function TerminalsLive({ list }: { list: { current: readonly TerminalRef[] } }) {
  list.current = useTerminals();
  return null;
}

export function CommandRow({ command, workspaceId, theme, compact }: { command: string; workspaceId: string | null; theme: Theme; compact: boolean }) {
  const t = useText();
  const mounted = usePaseo();
  const [busy, setBusy] = useState(false);
  const live = useRef<readonly TerminalRef[]>([]);
  const c = theme.colors;
  // The workspace's own host opens the terminal; the mounted app focuses it (its ref names that host).
  const hostId = workspaceId ? hostIdFor(workspaceId, notedHost()) : null;
  const owner = (workspaceId ? ownerPaseoFor(workspaceId) : null) ?? mounted;
  const terminals = (owner as { terminals?: unknown }).terminals;
  const focusable = (mounted as { terminals?: unknown }).terminals;
  // Hidden where the app can't focus a terminal tab (Paseo before 0.21), or the owner can't create one. Copy stays.
  const canOpen = !!workspaceId && typeof (terminals as Partial<TerminalApi> | undefined)?.create === "function" && canOpenTerminal(focusable, hostId);
  const copy = () => { void copyText(command).then(() => notice(t("needsYou.command.copied")), () => notice(t("needsYou.command.copyFailed"))); };
  const open = () => {
    if (!canOpen || busy) return;
    setBusy(true);
    const create = terminals as TerminalApi, focus = focusable as TerminalApi;
    void openInTerminal({ create: o => create.create(o), workspaceId: workspaceId!, command, name: t("needsYou.command.tabName"),
      focus: id => { const ref = knownTerminal(live.current, hostId!, id); if (!ref) throw new Error("The app hasn't listed the new terminal yet"); focus.ref(ref).focus?.(); } })
      .catch(() => notice(t("needsYou.command.openFailed")))
      .finally(() => setBusy(false));
  };
  return <View style={{ gap: 8 }}>
    {busy && canOpen && <CardBoundary theme={theme} compact={compact} name="terminals" drop><TerminalsLive list={live} /></CardBoundary>}
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0, borderRadius: 8, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1, paddingLeft: 10, paddingRight: 4, minHeight: compact ? 40 : 34 }}>
      <Text accessibilityLabel={t("needsYou.command.label", { command })} selectable numberOfLines={1} ellipsizeMode="middle" style={{ flex: 1, minWidth: 0, color: c.foreground, fontFamily: mono(), fontSize: 12, lineHeight: 18 }}>{command}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t("needsYou.command.copyLabel")} hitSlop={compact ? 8 : 4} onPress={copy}
        style={state => ({ paddingHorizontal: 8, minHeight: compact ? 36 : 26, justifyContent: "center", borderRadius: 6, backgroundColor: (state as { hovered?: boolean }).hovered ? c.surface2 : "transparent" })}>
        <Text style={{ color: c.foregroundMuted, fontSize: 12, lineHeight: 16, fontWeight: "500" }}>{t("needsYou.command.copy")}</Text>
      </Pressable>
    </View>
    {canOpen && <View style={{ flexDirection: "row" }}>
      <Button theme={theme} compact={compact} icon="SquareTerminal" title={t("needsYou.command.open")} accessibilityHint={t("needsYou.command.openHint")} loading={busy} disabled={busy} onPress={open} />
    </View>}
  </View>;
}
