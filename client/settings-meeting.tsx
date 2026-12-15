import { useState } from "react";
import { View } from "react-native";
import { Text } from "./text";
import { Button, Card, errorText, text, type Theme } from "./kit";
import { MEETING_DETAIL, fieldWords, meetingLine, useEverywhere, valueWords } from "../shared/settings-sync";
import { chooseSettingsHost, useSettingsSyncState } from "./settings-sync";

/**
 * The first meeting (your-settings-are-the-same-on-every-host, invariant 481): two hosts whose settings were set
 * differently before Follow-up kept them the same. Shown once, on Settings and on Home, until a host is picked (here, or
 * by an agent's `use_host_settings`); nothing is copied until then. The first button is the host with most tracked
 * workspaces. With one host, or nothing different, it draws nothing.
 */
export function SettingsMeetingCard({ theme, compact, inset = true }: { theme: Theme; compact: boolean; inset?: boolean }) {
  const state = useSettingsSyncState();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!state.unsettled.length || state.offer.length < 2) return null;
  const c = theme.colors; const t = text(c, compact);
  const labels = state.offer.map(o => o.label);
  const pick = (hostId: string) => { setBusy(hostId); setError(null); void chooseSettingsHost(hostId).catch(e => setError(errorText(e))).finally(() => setBusy(null)); };
  return <Card theme={theme} icon="Settings" title="Settings differ between hosts" tone="attention" compact={compact} style={inset ? undefined : { marginHorizontal: 0 }}>
    <View testID="follow-up-settings-meeting" style={{ paddingHorizontal: compact ? 14 : 12, paddingBottom: 12, gap: 8 }}>
      <Text style={t.body}>{meetingLine(labels, state.unsettled.length)}</Text>
      <Text style={t.meta}>{state.pending ? "Waiting for every host to be online to use your pick." : MEETING_DETAIL}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        {state.offer.map((o, i) => <Button key={o.hostId} testID={`follow-up-settings-use-${o.hostId}`} theme={theme} compact={compact} kind={i === 0 ? "primary" : "secondary"}
          title={useEverywhere(o.label, i === 0)} loading={busy === o.hostId} disabled={!!busy || state.pending} onPress={() => pick(o.hostId)} />)}
        <Button testID="follow-up-settings-meeting-details" theme={theme} compact={compact} kind="ghost" title={open ? "Hide what differs" : "See what differs"} onPress={() => setOpen(v => !v)} />
      </View>
      {!!error && <Text style={[t.meta, { color: c.statusDanger }]}>{error}</Text>}
      {open && <View testID="follow-up-settings-meeting-list" style={{ gap: 6, paddingTop: 2 }}>
        {state.unsettled.map(d => <View key={d.key} style={{ gap: 1 }}>
          <Text style={[t.body, { color: c.foreground }]}>{fieldWords(d.key)}</Text>
          <Text style={[t.meta, { fontVariant: ["tabular-nums"] }]}>{d.values.map(v => `${v.label}: ${valueWords(v.value)}`).join(" · ")}</Text>
        </View>)}
      </View>}
    </View>
  </Card>;
}
