import { useText } from "./i18n";
import * as sdk from "@getpaseo/plugin/client";
import type { PluginClientContext } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useReducer, useSyncExternalStore } from "react";
import { View } from "react-native";
import { Pressable, Text } from "./text";
import { focusRing, text, type Theme } from "./kit";
import { followUpHosts, otherHostLink, settingsHostLine } from "../shared/settings-hosts";
import type { SidebarHost } from "../shared/sidebar-hosts";
import type { SettingsCategory } from "../shared/settings-nav";
import { assistantHereLine } from "../shared/assistant-host";
import { useAssistantFleet, useAssistantHostLabel, useAssistantNotice, type AssistantCopy } from "./assistant-host";
import { syncedLine } from "../shared/settings-sync";
import { useSettingsSync, useSettingsSyncState, type SettingsSyncCopy } from "./settings-sync";
import { SettingsMeetingCard } from "./settings-meeting";

/**
 * settings-name-their-host (AGENTS.md invariant 453). Each host runs its own copy of Follow-up, and each copy's
 * settings are its host's. Every copy registers here, on `globalThis` (the one thing the copies share), with what
 * places it on its host and its own way into its settings (bound to its host by Paseo). A settings screen reads the
 * registry to name its host and link to every other host's settings; with one host it draws nothing.
 */
export type SettingsCopy = {
  /** The workspace ids this copy's host lists: which host it is (`assignHostSections`). */
  workspaceIds(): readonly string[];
  subscribe(listener: () => void): () => void;
  /** The host a mounted surface of this copy was given, if any. */
  knownHost(): string | null;
  /** Opens this copy's settings (its own host's) on `category`. */
  open(category?: SettingsCategory): void;
  /** This copy's own client, bound to its host (one-assistant-on-one-host: the app tells each copy where the Assistant is). */
  rpc?: AssistantCopy["rpc"];
  /** This copy's whole client, for its settings feed (your-settings-are-the-same-on-every-host, invariant 481). */
  client?: PluginClientContext;
};
type Registry = { copies: Map<string, SettingsCopy>; listeners: Set<() => void>; version: number; next: number };
const registry = (): Registry =>
  ((globalThis as { __followUpSettingsCopies?: Registry }).__followUpSettingsCopies ??= { copies: new Map(), listeners: new Set(), version: 0, next: 0 });
const bump = (reg: Registry) => { reg.version++; for (const l of [...reg.listeners]) l(); };

/** Registers this copy; returns its key (what its screens pass as `own`) and the remover. */
export function registerSettingsCopy(copy: SettingsCopy): { key: string; remove(): void } {
  const reg = registry();
  const key = `settings-${String(reg.next++).padStart(4, "0")}`;
  reg.copies.set(key, copy);
  bump(reg);
  return { key, remove: () => { if (reg.copies.delete(key)) bump(reg); } };
}

type Ref = { readonly hostId: string; readonly id: string };
type RefSdk = { useWorkspaces?(query?: { hosts?: string[] }): readonly Ref[]; useHosts?(): readonly SidebarHost[] };
const NO_REFS: readonly Ref[] = [];
const NO_HOSTS: readonly SidebarHost[] = [];

/** Every host with Follow-up, this copy's (`own.hostId`) first, with the key of the copy on it. */
export function useFollowUpHosts(own: { key: string; hostId: string }) {
  const refs = sdk as unknown as RefSdk;
  const hosts = refs.useHosts?.() ?? NO_HOSTS;
  const all = refs.useWorkspaces?.({}) ?? NO_REFS;
  const reg = registry();
  useSyncExternalStore(useCallback((f: () => void) => { reg.listeners.add(f); return () => { reg.listeners.delete(f); }; }, [reg]), () => reg.version, () => reg.version);
  // A copy's first workspace list arriving can place it, so each one re-renders this.
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { const offs = [...reg.copies.values()].map(c => c.subscribe(again)); return () => offs.forEach(off => off()); }, [reg.version]);
  const claims = [...reg.copies].map(([key, c]) => ({ key, workspaceIds: c.workspaceIds(), knownHost: c.knownHost() }));
  return followUpHosts(hosts, all, claims, own);
}

/** The line on top of every settings screen with two hosts or more: "Settings for dev-box", and the other hosts' links. */
export function SettingsHostBar({ own, host, category, theme, compact }: { own: string; host: { id: string; label: string } | undefined; category: SettingsCategory | null; theme: Theme; compact: boolean }) {
  const hosts = useFollowUpHosts({ key: own, hostId: host?.id ?? "" });
  const line = host ? settingsHostLine({ serverId: host.id, label: host.label }, hosts) : null;
  // one-assistant-on-one-host (invariant 478): Settings knows the fleet too, so it keeps the choice current and says
  // where the Assistant and its jobs run (their settings save there, from any host's screen).
  const all = (sdk as unknown as RefSdk).useHosts?.() ?? NO_HOSTS;
  const copies: AssistantCopy[] = hosts.flatMap(h => { const rpc = registry().copies.get(h.key)?.rpc; return rpc ? [{ hostId: h.host.serverId, label: h.host.label.trim() || h.host.serverId, online: h.host.status === "online", key: h.key, rpc }] : []; });
  useAssistantFleet(all, copies);
  const assistantLabel = useAssistantHostLabel();
  const tr = useText();
  const notice = useAssistantNotice();
  // your-settings-are-the-same-on-every-host (invariant 481): Settings keeps every host's settings the same while it is
  // open, and says so in place of "each host has its own" once two copies or more keep them the same.
  const syncCopies: SettingsSyncCopy[] = hosts.flatMap(h => { const r = registry().copies.get(h.key); return r?.rpc ? [{ hostId: h.host.serverId, label: h.host.label.trim() || h.host.serverId, online: h.host.status === "online", rpc: r.rpc, ...(r.client ? { client: r.client } : {}) }] : []; });
  useSettingsSync(syncCopies);
  const sync = useSettingsSyncState();
  const sl = syncedLine({ synced: sync.synced.map(h => h.label), older: sync.older.map(h => h.label), offline: sync.synced.filter(h => !h.online).map(h => h.label) }, tr);
  const synced = sl && sync.synced.length >= 2 ? sl : null;
  // The first meeting: the hosts still differ, and the card below says so and what to do; the line is the title only
  // (never "each host has its own", which the card's next sentence contradicts, nor a link to go edit the other).
  const meeting = !!synced && sync.unsettled.length > 0;
  if (!line) return null;
  const c = theme.colors; const t = text(c, compact);
  const open = (key: string) => registry().copies.get(key)?.open(category ?? undefined);
  // Synced: one line for every host; only a host on an older Follow-up keeps its own settings and its link.
  const olderIds = new Set(sync.older.map(h => h.hostId));
  const links = synced ? line.others.filter(o => olderIds.has(o.serverId)) : line.others;
  const lines = meeting ? synced!.notes : synced ? synced.lines : null;
  return <View style={{ gap: 10 }}>
  <View testID="follow-up-settings-host" style={{ gap: 2, paddingHorizontal: compact ? 0 : 5, maxWidth: 680 }}>
    <Text accessibilityRole="header" style={t.label}>{synced ? synced.title : line.title}</Text>
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12 }}>
      {lines ? lines.map((l, i) => <Text key={i} testID={l.startsWith("Settings are the same") ? "follow-up-settings-same" : undefined} style={[t.meta, { width: "100%" }]}>{l}</Text>) : <Text style={t.meta}>{line.line}</Text>}
      {links.map(o => <Pressable key={o.serverId} testID={`follow-up-settings-host-${o.serverId}`} accessibilityRole="link" hitSlop={6} onPress={() => open(o.key)}
        style={(s: { hovered?: boolean; pressed?: boolean; focused?: boolean }) => ({ alignSelf: "flex-start", minHeight: compact ? 44 : 28, justifyContent: "center", ...focusRing(s.focused, c) })}>
        <Text style={[t.body, { color: c.accent, fontWeight: "500" }]}>{otherHostLink(o)} →</Text>
      </Pressable>)}
    </View>
    {assistantLabel && <Text testID="follow-up-settings-assistant" style={t.meta}>{assistantHereLine(assistantLabel, tr)}</Text>}
    {notice && <Text testID="follow-up-settings-assistant-notice" style={[t.meta, { color: c.foreground }]}>{notice}</Text>}
  </View>
    <SettingsMeetingCard theme={theme} compact={compact} inset={false} />
  </View>;
}
