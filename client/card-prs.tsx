import { useMemo, useState } from "react";
import { View } from "react-native";
import { useRpc } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pressable, Text } from "./text";
import { errorText, useNow, type Theme } from "./kit";
import { withAlpha } from "./theme";
import { SmallButton } from "./pr-detail";
import { PRS_KEY } from "./prs-entry";
import { useText } from "./i18n";
import { ToastHost } from "./toasts";
import { dismissToast, pushToast, updateToast } from "./toast-store";
import { prBatchRpc, prInboxRpc } from "../shared/contracts";
import { buildInbox, inboxInputOf, type Outcome, type PrInboxView } from "../shared/pr-inbox";
import { UNDO_MS, UNDO_WAIT_MS, undoFlow } from "../shared/pr-undo";
import { prsView, type PrsRowView } from "../shared/card-prs";
import type { PrsBlock } from "../shared/cards";

/**
 * A `prs` block, live, wherever a card is drawn (the chat's card, docs/assistant-cards.md). It reads the Pull requests
 * page's own query (PRS_KEY, `follow.pr-inbox`: one cache with the page, read while on screen, never in the
 * background) and acts through the page's own path (`follow.pr-batch`, the same Undo toast): a click here is the
 * developer's click on the page. Every word comes from `prsView` (shared/card-prs.ts), never from the agent.
 */
export type PrsCardDeps = { openPrs: (params: Record<string, string>) => void };

const POLL_MS = 60_000; const READING_MS = 1_500;

function toOutcome(o: PrInboxView["outcomes"][string]): Outcome | null {
  if (o.action !== "add_reviewers") return null;
  if (o.state === "running") return { action: "add_reviewers", phase: "running" };
  if (o.state === "submitted") return { action: "add_reviewers", phase: "done" };
  return { action: "add_reviewers", phase: "failed", reason: o.result || undefined, ...(o.state === "uncertain" ? { unconfirmed: true } : {}) };
}

/** `card`: the Assistant's card id, sent with each press so its next turn reads what was pressed (docs/assistant-cards.md). */
export function PrsCard({ title, blocks, theme, compact, deps, card }: { title: string; blocks: PrsBlock[]; theme: Theme; compact: boolean; deps: PrsCardDeps; card?: string }) {
  const c = theme.colors;
  const tr = useText();
  const read = useRpc(prInboxRpc);
  const batch = useRpc(prBatchRpc);
  const cache = useQueryClient();
  const now = useNow(30_000);
  const q = useQuery({ queryKey: PRS_KEY, queryFn: () => read({}), refetchInterval: q => q.state.data?.reading ? READING_MS : POLL_MS, refetchIntervalInBackground: false, staleTime: 30_000, placeholderData: prev => prev });
  const v = q.data;
  const inbox = useMemo(() => v ? buildInbox({ ...inboxInputOf(v, now), repo: null }) : null, [v, now]);
  const [pending, setPending] = useState<Record<string, Outcome>>({});
  const outcomes = useMemo(() => {
    const out: Record<string, Outcome> = {};
    for (const [k, o] of Object.entries(v?.outcomes ?? {})) { const x = toOutcome(o); if (x) out[k] = x; }
    return { ...out, ...pending };
  }, [v, pending]);
  /** The page's act(): rows read "Requesting…" at once, one Undo toast for the batch, then the server's outcome. */
  const act = (keys: string[], undoing = false, reviewers?: string[]) => {
    setPending(p => ({ ...p, ...Object.fromEntries(keys.map(k => [k, { action: "add_reviewers", phase: "running" } as Outcome])) }));
    const undoAction = (onUndo: () => void) => [{ label: tr("cards.prs.undo"), onPress: onUndo }];
    const undo = undoing ? null : undoFlow("add_reviewers", keys, {
      push: (message, onUndo, waiting) => pushToast("success", message, undoAction(onUndo), { durationMs: waiting ? UNDO_WAIT_MS : UNDO_MS, keep: true }),
      update: (id, message, onUndo) => { updateToast(id, "success", message, undoAction(onUndo), { durationMs: UNDO_MS, keep: true }); },
      dismiss: dismissToast,
      run: (a, k, who) => { void batch({ action: a, keys: k, ...(who?.length ? { reviewers: who } : {}), ...(card ? { card } : {}) }).then(() => cache.invalidateQueries({ queryKey: PRS_KEY })); },
    });
    batch({ action: "add_reviewers", keys, ...(reviewers?.length ? { reviewers } : {}), ...(card ? { card } : {}) }).then(async r => {
      undo?.settle(r.results);
      await cache.invalidateQueries({ queryKey: PRS_KEY });
      setPending(p => { const n = { ...p }; for (const k of keys) delete n[k]; return n; });
    }, e => {
      undo?.settle([]);
      setPending(p => ({ ...p, ...Object.fromEntries(keys.map(k => [k, { action: "add_reviewers", phase: "failed", reason: errorText(e) } as Outcome])) }));
    });
  };
  const views = blocks.map(b => prsView(b, inbox, outcomes));
  const count = views.reduce((n, x) => n + x.count, 0);
  const openAll = () => deps.openPrs({ n: String(Date.now()) });
  const label = (size: number) => ({ color: c.foregroundMuted, fontSize: size, lineHeight: size + 5 });
  return <View testID="follow-up-prs-card" accessibilityLabel={title} style={{ width: "100%", maxWidth: compact ? undefined : 640, borderRadius: 10, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1, overflow: "hidden" }}>
    <ToastHost theme={theme} compact={compact} />
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: compact ? 14 : 12, paddingTop: compact ? 12 : 10, paddingBottom: 6 }}>
      <View style={{ width: compact ? 32 : 28, height: compact ? 32 : 28, borderRadius: 7, backgroundColor: c.surface2, alignItems: "center", justifyContent: "center" }}><Icon name="GitPullRequest" size={15} color={c.foregroundMuted} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: c.foreground, fontSize: compact ? 14 : 13, lineHeight: compact ? 20 : 18, fontWeight: "600" }}>{title}</Text>
        <Text style={label(12)}>{`${count === 1 ? tr("cards.prs.countOne") : tr("cards.prs.count", { count })}${views.some(x => x.reading) ? ` · ${tr("cards.prs.reading")}` : ""}`}</Text>
      </View>
      {!compact && <Pressable accessibilityRole="link" onPress={openAll} hitSlop={6}><Text style={{ color: c.foreground, fontSize: 12, fontWeight: "500" }}>{tr("cards.prs.openAll")}</Text></Pressable>}
    </View>
    {/* Phone: the bulk button under the header, so it shows above the fold instead of under the composer. */}
    {compact && views.map((view, i) => view.all && <View key={`all${i}`} style={{ paddingHorizontal: 14, paddingTop: 4, paddingBottom: 4 }}>
      <SmallButton theme={theme} compact kind="primary" icon="UserPlus" title={view.all.label} onPress={() => act(view.all!.keys)} />
    </View>)}
    {views.map((view, i) => <View key={i}>
      {view.groups.map(g => <View key={g.repo}>
        <Text style={{ ...label(11), paddingHorizontal: compact ? 14 : 12, paddingTop: 8, paddingBottom: 2, fontWeight: "600", letterSpacing: 0.4, textTransform: "uppercase" }}>{`${g.repo} · ${g.rows.length}`}</Text>
        {g.rows.map(r => <PrsRow key={r.key} row={r} theme={theme} compact={compact} onOpen={() => deps.openPrs({ item: r.key, n: String(Date.now()) })} onPress={() => r.state === "pick" ? deps.openPrs({ item: r.key, n: String(Date.now()) }) : act([r.key])} />)}
      </View>)}
      {!!view.more && <Text style={{ ...label(12), paddingHorizontal: compact ? 14 : 12, paddingTop: 8 }}>{view.more}</Text>}
      {!compact && view.all && <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingTop: 10 }}>
        <SmallButton theme={theme} compact={compact} kind="primary" icon="UserPlus" title={view.all.label} onPress={() => act(view.all!.keys)} />
      </View>}
    </View>)}
    {compact && <Pressable accessibilityRole="link" onPress={openAll} style={{ paddingHorizontal: 14, paddingTop: 12, minHeight: 44, justifyContent: "center" }}><Text style={{ color: c.foreground, fontSize: 14, fontWeight: "500" }}>{tr("cards.prs.openAll")}</Text></Pressable>}
    <View style={{ height: compact ? 8 : 12 }} />
  </View>;
}

function PrsRow({ row, theme, compact, onOpen, onPress }: { row: PrsRowView; theme: Theme; compact: boolean; onOpen: () => void; onPress: () => void }) {
  const c = theme.colors;
  const tr = useText();
  const ink = row.tone === "success" ? c.statusSuccess : row.tone === "warning" ? c.statusWarning : row.tone === "danger" ? c.statusDanger : c.foregroundMuted;
  const glyph = row.state === "merged" ? "GitMerge" : row.state === "done" ? "Check" : row.state === "asked" ? "Users" : row.state === "gone" ? "CircleSlash" : "GitPullRequest";
  const quiet = row.state === "merged" || row.state === "gone";
  return <View accessibilityLabel={`${row.ref} ${row.title}, ${row.word}`} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: compact ? 14 : 12, paddingRight: compact ? 14 : 10, minHeight: compact ? 60 : 48, paddingVertical: 6,
    borderLeftWidth: 2, borderLeftColor: row.changed ? withAlpha(c.accent, 0.7) : "transparent" }}>
    <Icon name={glyph} size={14} color={row.state === "done" ? c.statusSuccess : c.foregroundMuted} />
    <Pressable accessibilityRole="link" accessibilityLabel={`${row.ref} · ${tr("cards.prs.openAll")}`} onPress={onOpen} style={{ flex: 1, minWidth: 0, gap: 1 }}>
      <Text numberOfLines={compact ? 2 : 1} style={{ color: quiet ? c.foregroundMuted : c.foreground, fontSize: compact ? 15 : 13, lineHeight: compact ? 20 : 18, fontWeight: "500" }}>{row.title}</Text>
      <Text numberOfLines={1} style={{ color: c.foregroundMuted, fontSize: compact ? 13 : 12, lineHeight: compact ? 18 : 16 }}>
        <Text style={{ fontVariant: ["tabular-nums"] }}>{row.ref}</Text><Text>{" · "}</Text><Text style={{ color: ink, fontWeight: row.state === "done" || row.changed ? "600" : "400" }}>{row.word}</Text>
      </Text>
    </Pressable>
    {/* A phone row keeps its title's width: the action is its icon, its words the accessible name (the bulk button keeps its label). */}
    {row.button && <SmallButton theme={theme} compact={compact} iconOnly={compact} title={row.button.label} icon={row.state === "failed" ? "RotateCcw" : "UserPlus"} onPress={onPress} />}
    {row.state === "running" && <SmallButton theme={theme} compact={compact} iconOnly={compact} title={tr("cards.prs.requesting")} spinning disabled onPress={() => undefined} />}
  </View>;
}
