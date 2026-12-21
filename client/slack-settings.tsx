import { useEffect, useState } from "react";
import { View } from "react-native";
import { SettingsCard, SettingsSection, copyText } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRoutedRpc } from "./fleet";
import { ScrollView } from "./keyboard";
import { Text } from "./text";
import { Field } from "./field";
import { Button, SubmitScope, errorText, text, type Theme } from "./kit";
import { FeatureBody, FeatureSwitch, useFeature } from "./features";
import { useText } from "./i18n";
import { notice, pushToast } from "./toast-store";
import { overseerAskRpc, slackActRpc, slackStatusRpc } from "../shared/contracts";
import type { SlackStatus } from "../shared/channel";
import type { SlackBackoffReason } from "../shared/slack";

const KEY = ["follow-up", "slack-status"] as const;
/** While the line retries, or right after Connect was asked (the Assistant is getting the tokens): read again this often. */
const POLL_MS = 5_000;
/** How long a Connect ask keeps the status polling for the connection to come up. */
const ASK_POLL_MS = 10 * 60_000;

/** The status line's words: one state, from the line's own status (never a token). */
export function slackStatusLine(s: SlackStatus | null | undefined, tr: ReturnType<typeof useText>): string {
  if (!s || !s.connected) return tr("slack.status.off");
  const team = s.team?.name ?? "Slack";
  if (s.transport.state === "unauthorized") return tr("slack.status.unauthorized");
  if (s.transport.state === "backoff") {
    const known = s.transport.reason as SlackBackoffReason | null | undefined;
    return tr("slack.status.backoff", { team, why: known ? tr(`slack.status.retry.${known}`) : s.transport.lastError ?? "", seconds: Math.max(1, Math.round((s.transport.retryInMs ?? 0) / 1000)) });
  }
  return tr("slack.status.connected", { team });
}

/**
 * Settings → Agents → Slack (docs/channels.md#slack): the line's one switch, off by default (invariant 1110); under it,
 * while on, the status, the setup steps with the app manifest, Connect with the Assistant (the tokens only through
 * request_secrets, never typed here), the one member id, the DM link and Disconnect. Off: nothing is read. The manifest
 * and the Assistant's ask come with the status (`setup`), so neither ships in the client.
 */
export function SlackSettings({ theme, compact }: { theme: Theme; compact: boolean }) {
  const tr = useText(); const c = theme.colors; const t = text(c, compact);
  const on = useFeature("slack").on;
  const read = useRoutedRpc(slackStatusRpc); const act = useRoutedRpc(slackActRpc); const ask = useRoutedRpc(overseerAskRpc);
  const cache = useQueryClient();
  const [askedAt, setAskedAt] = useState<number | null>(null);
  const status = useQuery({
    queryKey: KEY, enabled: on, staleTime: 0, retry: false, refetchOnWindowFocus: true,
    queryFn: () => read({}),
    refetchInterval: q => {
      const s = q.state.data as SlackStatus | undefined;
      if (s?.transport.state === "backoff" || (s?.connected && s.aacVoice === null)) return POLL_MS;
      return askedAt !== null && !s?.connected && Date.now() - askedAt < ASK_POLL_MS ? POLL_MS : false;
    },
  });
  const s = status.data ?? null;
  const [user, setUser] = useState(s?.user ?? "");
  useEffect(() => { setUser(s?.user ?? ""); }, [s?.user]);
  const change = useMutation({
    mutationFn: (input: Parameters<typeof act>[0]) => act(input),
    onSuccess: next => cache.setQueryData(KEY, next),
    onError: e => pushToast("error", tr("slack.saveFailed", { why: errorText(e) })),
  });
  const setup = s?.setup;
  const connect = () => { if (setup) void ask({ text: setup.ask }).then(() => { setAskedAt(Date.now()); notice(tr("slack.connectHint")); }, e => pushToast("error", tr("slack.askFailed", { why: errorText(e) }))); };
  const copy = (value: string) => { void copyText(value).then(() => notice(tr("slack.steps.copied")), () => notice(tr("slack.steps.copyFailed"))); };
  const pad = { paddingHorizontal: compact ? 16 : 14, paddingVertical: 10, gap: 6 } as const;
  const mono = { fontFamily: "monospace", fontSize: 12, lineHeight: 16, color: c.foreground } as const;
  const field = { flex: 1, minWidth: 0, minHeight: compact ? 44 : 32, paddingHorizontal: 10, borderRadius: 6, borderWidth: 1, borderColor: c.border, color: c.foreground, fontSize: compact ? 15 : 13, backgroundColor: c.surface0 } as const;
  const userDirty = user.trim() !== (s?.user ?? "") && user.trim().length > 0;
  const saveUser = () => change.mutate({ action: "user", user: user.trim() });
  const tone = !s?.connected ? c.foregroundMuted : s.transport.state === "connected" ? c.statusSuccess : s.transport.state === "unauthorized" ? c.statusDanger : c.statusWarning;

  return <SettingsSection title={tr("slack.section")}>
    <FeatureSwitch id="slack" />
    <FeatureBody id="slack">
      <SettingsCard testID="slack-status">
        <View style={pad}>
          <Text style={[t.label, { color: tone }]}>{status.error ? tr("slack.readFailed", { why: errorText(status.error) }) : slackStatusLine(s, tr)}</Text>
          {s?.connected && <Text style={t.meta}>{s.user ? tr("slack.status.answers", { user: s.user }) : tr("slack.status.noUser")}</Text>}
          {!!s?.dropped && <Text style={t.meta}>{tr("slack.status.dropped", { count: s.dropped })}</Text>}
          {s?.connected && s.aacVoice === "needs-ffmpeg" && <Text style={[t.meta, { color: c.statusWarning }]} testID="slack-aac-voice">{tr("slack.status.aacNeedsFfmpeg")}</Text>}
        </View>
      </SettingsCard>
      {!s?.connected || s.transport.state === "unauthorized" ? <SettingsCard testID="slack-steps">
        <View style={pad}>
          <Text style={t.label}>{tr("slack.steps.title")}</Text>
          <Text style={t.meta}>{tr("slack.steps.one")}</Text>
          <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 6, backgroundColor: c.surface0, padding: 10, gap: 6 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={t.meta}>{tr("slack.steps.manifest")}</Text>
              <Button theme={theme} compact={compact} kind="ghost" title={tr("slack.steps.copy")} onPress={() => setup && copy(setup.manifest)} testID="slack-manifest-copy" />
            </View>
            <ScrollView style={{ maxHeight: 180 }} nestedScrollEnabled testID="slack-manifest">
              <Text style={mono} selectable>{setup?.manifest}</Text>
            </ScrollView>
          </View>
          <Text style={t.meta}>{tr("slack.steps.two")}</Text>
          <Text style={t.meta}>{tr("slack.steps.three")}</Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <Button theme={theme} compact={compact} kind="primary" title={tr("slack.connect")} onPress={connect} testID="slack-connect" />
            <Text style={[t.meta, { flexShrink: 1 }]}>{tr("slack.connectHint")}</Text>
          </View>
        </View>
      </SettingsCard> : null}
      <SettingsCard>
        <View style={pad}>
          <Text style={t.label}>{tr("slack.user")}</Text>
          <SubmitScope enabled={userDirty} onSubmit={saveUser} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Field accessibilityLabel={tr("slack.user")} value={user} onChangeText={setUser} placeholder={tr("slack.userPlaceholder")} placeholderTextColor={c.foregroundMuted} autoCapitalize="characters" autoCorrect={false} style={field} />
            {userDirty && <Button theme={theme} compact={compact} kind="primary" shortcut title={tr("slack.save")} onPress={saveUser} />}
          </SubmitScope>
          <Text style={t.meta}>{tr("slack.userHint")}</Text>
        </View>
      </SettingsCard>
      {s?.connected && <SettingsCard testID="slack-connected">
        {s.dmLink && <View style={pad}>
          <Text style={t.label}>{tr("slack.dm")}</Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={[mono, { flex: 1, minWidth: 0 }]} selectable numberOfLines={1}>{s.dmLink}</Text>
            <Button theme={theme} compact={compact} title={tr("slack.steps.copy")} onPress={() => copy(s.dmLink!)} testID="slack-dm-copy" />
          </View>
          <Text style={t.meta}>{tr("slack.dmHint")}</Text>
        </View>}
        <View style={[pad, { flexDirection: "row", alignItems: "center", gap: 10 }]}>
          <Button theme={theme} compact={compact} kind="danger" title={tr("slack.disconnect")} loading={change.isPending} onPress={() => change.mutate({ action: "disconnect" })} testID="slack-disconnect" />
          <Text style={[t.meta, { flexShrink: 1 }]}>{tr("slack.disconnectHint")}</Text>
        </View>
      </SettingsCard>}
      <Text style={[t.meta, { marginTop: 4, paddingHorizontal: compact ? 6 : 5 }]}>{tr("slack.voice")}</Text>
    </FeatureBody>
  </SettingsSection>;
}
