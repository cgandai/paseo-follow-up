import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Platform, TextInput, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { useRoutedRpc as useRpc } from "./fleet";
import { Pressable, Text } from "./text";
import { Button, errorText, focusRing, text, type Theme } from "./kit";
import { isLight, withAlpha } from "./theme";
import { RichText } from "./rich-text";
import { AfterDelay, Skeleton, Spinner, skeletonColor } from "./motion";
import { KeysSheet } from "./catch-up";
import { pushToast } from "./toast-store";
import { useHoverWithin } from "./hover-within";
import { openNew } from "./new";
import { issueDecideRpc, issueTriageRpc } from "../shared/contracts";
import {
  DECISION, DECISION_ORDER, canUndo, decisionLine, decisionOfKey, issueNumberOf, likelyDuplicates, nextAfter, triageKeysSheet,
  type Decision, type DecisionRecord, type TriageIssue, type TriageView,
} from "../shared/issue-triage";

/**
 * The Pull requests page's Issues view (docs/prs.md#issues): one repository's open issues nobody is assigned to, one
 * at a time. One key per decision (F D N C H), the next issue comes up, and every decision has Undo (U, the toast, or
 * the row). A decided row stays where it was, marked, until the next read: rows never move under the pointer
 * (invariant 489).
 */
const POLL_MS = 60_000;
const LIST_W = 440;
const ago = (t: number, now: number) => { const m = Math.max(0, Math.round((now - t) / 60_000)); return m < 60 ? `${m}m` : m < 48 * 60 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };

type Made = Record<number, DecisionRecord>;

export function IssuesView({ theme, compact, repo, header, onRepos, openLink, openWorkspace }: {
  theme: Theme; compact: boolean; repo: string | null; header: ReactNode;
  /** The repositories the view can show and the one it shows: the header's picker. */
  onRepos: (r: { choices: string[]; shown: string | null }) => void;
  openLink: (url: string) => void; openWorkspace?: (id: string) => void;
}) {
  const c = theme.colors;
  const read = useRpc(issueTriageRpc);
  const decide = useRpc(issueDecideRpc);
  const cache = useQueryClient();
  const key = ["follow-up", "issue-triage", repo ?? ""] as const;
  const q = useQuery({ queryKey: key, queryFn: () => read({ repo, fresh: false }), refetchInterval: POLL_MS, refetchIntervalInBackground: false, staleTime: 30_000 });
  const v = q.data as TriageView | undefined;
  useEffect(() => { if (v) onRepos({ choices: v.repos, shown: v.repo }); }, [v?.repo, v?.repos.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  // Decisions made on this screen since its last read: the row stays, marked (invariant 489), until the next read.
  const [made, setMade] = useState<Made>({});
  const [running, setRunning] = useState<Record<number, Decision>>({});
  // The rows as drawn: the read's queue, plus any row decided here that the next read dropped, in its old place.
  const held = useRef<TriageIssue[]>([]);
  const rows = useMemo(() => {
    const fresh = v?.queue ?? [];
    const keep = held.current.filter(i => made[i.number] && !fresh.some(f => f.number === i.number));
    const merged = [...fresh];
    for (const i of keep) { const at = held.current.indexOf(i); merged.splice(Math.min(at, merged.length), 0, i); }
    held.current = merged;
    return merged;
  }, [v, made]);
  const [open, setOpen] = useState<number | null>(null);
  const [dupFor, setDupFor] = useState<number | null>(null);
  const [keys, setKeys] = useState(false);
  const order = rows.map(i => i.number);
  const decidedNow = new Set(Object.keys(made).map(Number).filter(n => !made[n]!.undone));
  const shown = open ?? (compact ? null : rows.find(i => !decidedNow.has(i.number))?.number ?? null);
  const issue = rows.find(i => i.number === shown) ?? null;
  const lastUndoable = Object.values(made).filter(r => canUndo(r, now)).sort((a, b) => b.at - a.at)[0] ?? null;

  const run = (i: TriageIssue, d: Decision, duplicateOf?: number) => {
    if (!v?.repo || running[i.number]) return;
    if (DECISION[d].needs === "issue" && !duplicateOf) { setDupFor(i.number); setOpen(i.number); return; }
    setDupFor(null);
    if (d === "agent") {
      if (i.workspace && openWorkspace) { openWorkspace(i.workspace.id); return; }
      openNew({ source: i.url });
    }
    setRunning(r => ({ ...r, [i.number]: d }));
    const next = nextAfter(order, i.number, decidedNow);
    setOpen(compact ? null : next);
    decide({ repo: v.repo, number: i.number, decision: d, ...(duplicateOf ? { duplicateOf } : {}) }).then(rec => {
      setMade(m => ({ ...m, [i.number]: rec }));
      pushToast("success", decisionLine(rec), DECISION[d].undo === "none" && d === "agent" ? [] : [{ label: "Undo", onPress: () => undo(rec) }], { durationMs: 8_000, keep: true });
    }, e => {
      pushToast("error", `#${i.number}: ${errorText(e)}`);
      setOpen(i.number);
    }).finally(() => setRunning(r => { const n = { ...r }; delete n[i.number]; return n; }));
  };
  const undo = (rec: DecisionRecord) => {
    decide({ repo: rec.repo, number: rec.number, decision: rec.decision, undo: true }).then(back => {
      setMade(m => ({ ...m, [rec.number]: back }));
      pushToast("success", `#${rec.number} is back in the queue`);
      void cache.invalidateQueries({ queryKey: key });
    }, e => pushToast("error", errorText(e)));
  };

  // Keys (desktop web): the walk, one key per decision, U undo, S the sheet. Never while typing or under a dialog.
  useEffect(() => {
    if (Platform.OS !== "web" || compact) return;
    type K = { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; repeat: boolean; target: unknown; preventDefault(): void };
    const typing = (t: unknown) => { const el = t as { tagName?: string; isContentEditable?: boolean } | null; return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || !!el.isContentEditable); };
    const onKey = (e: K) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const at = shown == null ? -1 : order.indexOf(shown);
      if (k === "j" || k === "arrowdown") { const n = order[Math.min(order.length - 1, at + 1)]; if (n != null) { setOpen(n); e.preventDefault(); } return; }
      if (k === "k" || k === "arrowup") { const n = order[Math.max(0, at - 1)]; if (n != null) { setOpen(n); e.preventDefault(); } return; }
      if (k === "s") { setKeys(o => !o); e.preventDefault(); return; }
      if (k === "u" && lastUndoable) { undo(lastUndoable); e.preventDefault(); return; }
      if (k === "o" || k === "enter") { if (issue) openLink(issue.url); e.preventDefault(); return; }
      if (k === "escape") { if (dupFor) setDupFor(null); return; }
      const d = decisionOfKey(e);
      if (d && issue && !e.repeat && !decidedNow.has(issue.number)) { e.preventDefault(); run(issue, d); }
    };
    const doc = (globalThis as unknown as { document?: { addEventListener(t: string, f: (e: K) => void): void; removeEventListener(t: string, f: (e: K) => void): void } }).document;
    doc?.addEventListener("keydown", onKey); return () => doc?.removeEventListener("keydown", onKey);
  });

  const t = text(c, compact);
  const loading = !v && !q.error;
  const left = rows.filter(i => !decidedNow.has(i.number)).length;
  const meta = v ? `${left} to triage${v.total && v.total > v.queue.length ? ` of ${v.total}` : ""} · ${Object.values(made).filter(r => !r.undone).length + v.decided.filter(r => !r.undone && !made[r.number]).length} decided today` : null;
  const sheet = keys ? <KeysSheet theme={theme} label="Issue keys" keyWidth={64} onClose={() => setKeys(false)} sections={triageKeysSheet({ issue: !!issue, undo: !!lastUndoable })} /> : null;
  const earlier = (v?.decided ?? []).filter(r => !rows.some(i => i.number === r.number));

  const list = <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: compact ? 16 : 20, paddingBottom: 40, gap: 14 }}>
    {loading ? <ListSkeleton theme={theme} /> : q.error && !v ? <Text style={[t.body, { color: c.statusDanger }]}>{`Couldn't read the issues: ${errorText(q.error)}`}</Text> : <>
      <Card theme={theme} title="To triage" count={left}>
        {rows.length === 0 ? <Text style={[t.meta, { padding: 14 }]}>Nothing to triage. Every open issue here has someone on it.</Text>
          : rows.map((i, n) => <IssueRow key={i.number} theme={theme} compact={compact} issue={i} first={n === 0} now={now} open={shown === i.number}
            made={made[i.number]} running={running[i.number]} onPress={() => setOpen(i.number)} onUndo={() => made[i.number] && undo(made[i.number]!)} />)}
      </Card>
      {earlier.length > 0 && <Card theme={theme} title="Decided today" count={earlier.length} quiet>
        {earlier.map((r, n) => <DecidedRow key={`${r.number}-${r.at}`} theme={theme} rec={r} first={n === 0} now={now} onUndo={() => undo(r)} />)}
      </Card>}
    </>}
  </ScrollView>;

  const pane = issue ? <IssuePane theme={theme} compact={compact} issue={issue} now={now} others={rows} made={made[issue.number]} running={running[issue.number]}
    dup={dupFor === issue.number} onDup={n => run(issue, "duplicate", n)} onCancelDup={() => setDupFor(null)}
    onDecide={d => run(issue, d)} onUndo={() => made[issue.number] && undo(made[issue.number]!)} openLink={openLink} onBack={compact ? () => setOpen(null) : undefined} /> : null;

  const metaLine = <View style={{ paddingHorizontal: compact ? 16 : 20, paddingBottom: 10, minHeight: 17 }}>
    {meta ? <Text style={t.meta}>{meta}</Text> : <AfterDelay><Skeleton width={160} height={8} color={skeletonColor(c)} /></AfterDelay>}
  </View>;
  if (compact) return <View style={{ flex: 1, backgroundColor: c.surface0 }}>
    {pane ?? <>{header}{metaLine}{list}</>}
  </View>;
  return <View style={{ flex: 1, backgroundColor: c.surface0 }}>
    {header}
    {metaLine}
    <View style={{ flex: 1, flexDirection: "row", borderTopWidth: 1, borderTopColor: quietLine(c) }}>
      <View style={{ width: LIST_W, borderRightWidth: 1, borderRightColor: quietLine(c), paddingTop: 14 }}>{list}</View>
      <View style={{ flex: 1, minWidth: 0 }}>{pane ?? (loading ? <PaneSkeleton theme={theme} /> : <EmptyPane theme={theme} />)}</View>
    </View>
    {sheet}
  </View>;
}

/** The dividers between rows: quiet in dark (the PRs page's ruling, 12-15: white lines were too loud). */
const quietLine = (c: Theme["colors"]) => isLight(c) ? c.border : withAlpha(c.foreground, 0.07);

function Card({ theme, title, count, quiet = false, children }: { theme: Theme; title: string; count: number; quiet?: boolean; children: ReactNode }) {
  const c = theme.colors;
  return <View style={{ gap: 6 }}>
    <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8, paddingHorizontal: 2 }}>
      <Text style={text(c).section}>{title}</Text>
      <Text style={[text(c).small, { fontWeight: "600" }]}>{String(count)}</Text>
    </View>
    <View style={{ borderWidth: 1, borderColor: quietLine(c), borderRadius: 10, overflow: "hidden", opacity: quiet ? 0.92 : 1 }}>{children}</View>
  </View>;
}

function LabelChip({ theme, name, color }: { theme: Theme; name: string; color: string }) {
  const c = theme.colors; const hex = `#${color}`;
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, height: 18, borderRadius: 9, borderWidth: 1, borderColor: withAlpha(hex, isLight(c) ? 0.45 : 0.5), backgroundColor: withAlpha(hex, isLight(c) ? 0.1 : 0.16) }}>
    <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: hex }} />
    <Text numberOfLines={1} style={{ fontSize: 11, lineHeight: 14, color: c.foreground }}>{name}</Text>
  </View>;
}

const toneOf = (d: Decision, c: Theme["colors"]) => d === "mine" ? c.accent : d === "agent" ? c.accent : d === "completed" ? c.statusSuccess : c.foregroundMuted;

function IssueRow({ theme, compact, issue: i, first, now, open, made, running, onPress, onUndo }: {
  theme: Theme; compact: boolean; issue: TriageIssue; first: boolean; now: number; open: boolean; made?: DecisionRecord; running?: Decision; onPress: () => void; onUndo: () => void;
}) {
  const c = theme.colors; const hw = useHoverWithin();
  const done = made && !made.undone;
  return <View {...hw.props}><Pressable accessibilityRole="button" accessibilityLabel={`#${i.number} ${i.title}`} aria-selected={open} onPress={onPress}
    style={s => ({ ...focusRing(!!(s as { focused?: boolean }).focused, c, true), flexDirection: "row", gap: 10, paddingHorizontal: 12, paddingVertical: compact ? 12 : 9,
      borderTopWidth: first ? 0 : 1, borderTopColor: quietLine(c), backgroundColor: open ? c.surface2 : hw.shown ? c.surface1 : "transparent" })}>
    <View style={{ width: 3, alignSelf: "stretch", borderRadius: 2, backgroundColor: open ? c.accent : "transparent", marginLeft: -8 }} />
    <View style={{ flex: 1, minWidth: 0, gap: 3, opacity: done ? 0.55 : 1 }}>
      <View style={{ flexDirection: "row", gap: 6, alignItems: "baseline" }}>
        <Text style={{ color: c.foregroundMuted, fontSize: 12, fontVariant: ["tabular-nums"] }}>{`#${i.number}`}</Text>
        <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: c.foreground, fontSize: 13, lineHeight: 18, fontWeight: "500", textDecorationLine: done && made!.decision !== "mine" && made!.decision !== "agent" ? "line-through" : "none" }}>{i.title}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 18, flexWrap: "nowrap", overflow: "hidden" }}>
        {running ? <><Spinner color={c.foregroundMuted} size={11} /><Text style={{ fontSize: 12, color: c.foregroundMuted }}>{DECISION[running].label.replace("…", "")}</Text></>
          : done ? <><Icon name={DECISION[made!.decision].icon} size={12} color={toneOf(made!.decision, c)} /><Text style={{ fontSize: 12, fontWeight: "600", color: toneOf(made!.decision, c) }}>{made!.decision === "duplicate" ? `Duplicate of #${made!.duplicateOf}` : DECISION[made!.decision].done}</Text></>
          : <>
            <Text numberOfLines={1} style={{ fontSize: 12, color: c.foregroundMuted, flexShrink: 0 }}>{`${i.author ?? "ghost"} · ${ago(i.createdAt, now)}`}</Text>
            {i.comments > 0 && <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}><Icon name="MessageSquare" size={11} color={c.foregroundMuted} /><Text style={{ fontSize: 12, color: c.foregroundMuted, fontVariant: ["tabular-nums"] }}>{String(i.comments)}</Text></View>}
            {i.workspace && <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}><Icon name="Bot" size={11} color={c.accent} /><Text numberOfLines={1} style={{ fontSize: 12, color: c.accent }}>In a workspace</Text></View>}
            {i.labels.slice(0, 2).map(l => <LabelChip key={l.name} theme={theme} name={l.name} color={l.color} />)}
          </>}
      </View>
    </View>
    {done && canUndo(made!, now) && <View style={{ justifyContent: "center" }}><Button theme={theme} compact={compact} kind="ghost" title="Undo" icon="Undo2" onPress={onUndo} /></View>}
  </Pressable></View>;
}

function DecidedRow({ theme, rec, first, now, onUndo }: { theme: Theme; rec: DecisionRecord; first: boolean; now: number; onUndo: () => void }) {
  const c = theme.colors;
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: first ? 0 : 1, borderTopColor: quietLine(c) }}>
    <Icon name={DECISION[rec.decision].icon} size={13} color={rec.undone ? c.foregroundMuted : toneOf(rec.decision, c)} />
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text numberOfLines={1} style={{ fontSize: 13, color: rec.undone ? c.foregroundMuted : c.foreground }}>{`#${rec.number} ${rec.title}`}</Text>
      <Text numberOfLines={1} style={{ fontSize: 12, color: c.foregroundMuted }}>{rec.undone ? "Undone · back in the queue" : `${rec.decision === "duplicate" ? `Duplicate of #${rec.duplicateOf}` : DECISION[rec.decision].done} · ${ago(rec.at, now)} ago${rec.by === "agent" ? " · by an agent" : ""}`}</Text>
    </View>
    {canUndo(rec, now) && <Button theme={theme} compact={false} kind="ghost" title="Undo" onPress={onUndo} />}
  </View>;
}

function IssuePane({ theme, compact, issue: i, now, others, made, running, dup, onDup, onCancelDup, onDecide, onUndo, openLink, onBack }: {
  theme: Theme; compact: boolean; issue: TriageIssue; now: number; others: readonly TriageIssue[]; made?: DecisionRecord; running?: Decision;
  dup: boolean; onDup: (n: number) => void; onCancelDup: () => void; onDecide: (d: Decision) => void; onUndo: () => void; openLink: (url: string) => void; onBack?: () => void;
}) {
  const c = theme.colors; const t = text(c, compact);
  const done = made && !made.undone;
  const alike = useMemo(() => likelyDuplicates(i, others), [i, others]);
  const bar = <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
    {DECISION_ORDER.map(d => <DecisionButton key={d} theme={theme} compact={compact} d={d} disabled={!!running || !!done} running={running === d} label={d === "agent" && i.workspace ? "Open workspace" : undefined} onPress={() => onDecide(d)} />)}
  </View>;
  return <View style={{ flex: 1 }}>
    <View style={{ paddingHorizontal: compact ? 16 : 24, paddingTop: compact ? 10 : 18, paddingBottom: 14, gap: 10, borderBottomWidth: 1, borderBottomColor: quietLine(c) }}>
      {onBack && <Pressable accessibilityRole="button" accessibilityLabel="Back to the issues" onPress={onBack} style={{ flexDirection: "row", alignItems: "center", gap: 4, minHeight: 32 }}><Icon name="ChevronLeft" size={16} color={c.foregroundMuted} /><Text style={t.meta}>Issues</Text></Pressable>}
      <View style={{ gap: 4 }}>
        <Text style={[t.title, { fontSize: compact ? 18 : 17, lineHeight: compact ? 24 : 23 }]}>{i.title}</Text>
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
          <Pressable accessibilityRole="link" onPress={() => openLink(i.url)}><Text style={[t.meta, { color: c.accent }]}>{`#${i.number}`}</Text></Pressable>
          <Text style={t.meta}>{`opened by ${i.author ?? "ghost"} ${ago(i.createdAt, now)} ago`}</Text>
          {i.comments > 0 && <Text style={t.meta}>{`· ${i.comments} comment${i.comments === 1 ? "" : "s"}`}</Text>}
          {i.labels.map(l => <LabelChip key={l.name} theme={theme} name={l.name} color={l.color} />)}
        </View>
      </View>
      {done ? <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8, backgroundColor: withAlpha(toneOf(made!.decision, c), 0.1) }}>
        <Icon name={DECISION[made!.decision].icon} size={14} color={toneOf(made!.decision, c)} />
        <Text style={[t.body, { flex: 1, fontWeight: "600" }]}>{decisionLine(made!)}</Text>
        {canUndo(made!, now) && <Button theme={theme} compact={compact} kind="secondary" title="Undo" icon="Undo2" keyHint="U" onPress={onUndo} />}
      </View> : bar}
      {dup && !done && <DuplicateBox theme={theme} compact={compact} issue={i} alike={alike} onPick={onDup} onCancel={onCancelDup} />}
    </View>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: compact ? 16 : 24, paddingVertical: 16, gap: 16 }}>
      {i.body.trim() ? <RichText markdown={c} selectable style={[t.body, { lineHeight: 20 }]}>{i.body}</RichText> : <Text style={[t.meta, { fontStyle: "italic" }]}>No description.</Text>}
      {!dup && !done && alike.length > 0 && <View style={{ gap: 6, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: quietLine(c), backgroundColor: c.surface1 }}>
        <Text style={text(c).section}>Looks like</Text>
        {alike.slice(0, 3).map(o => <View key={o.number} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text numberOfLines={1} style={[t.body, { flex: 1 }]}><Text style={{ color: c.foregroundMuted }}>{`#${o.number} `}</Text>{o.title}</Text>
          <Button theme={theme} compact={compact} kind="ghost" title="Duplicate of this" onPress={() => onDup(o.number)} />
        </View>)}
      </View>}
    </ScrollView>
  </View>;
}

function DecisionButton({ theme, compact, d, disabled, running, label, onPress }: { theme: Theme; compact: boolean; d: Decision; disabled: boolean; running: boolean; label?: string; onPress: () => void }) {
  const spec = DECISION[d];
  return <View {...(Platform.OS === "web" ? { title: spec.tip } as object : {})}>
    <Button theme={theme} compact={compact} kind={d === "mine" ? "primary" : "secondary"} icon={spec.icon} title={label ?? spec.label} keyHint={spec.key} loading={running} disabled={disabled} accessibilityHint={spec.tip} onPress={onPress} />
  </View>;
}

/** Duplicate of…: the one thing GitHub needs, the issue's number. Looks-alike first (1–3 pick), or type a number. */
function DuplicateBox({ theme, compact, issue, alike, onPick, onCancel }: { theme: Theme; compact: boolean; issue: TriageIssue; alike: readonly Pick<TriageIssue, "number" | "title">[]; onPick: (n: number) => void; onCancel: () => void }) {
  const c = theme.colors; const t = text(c, compact);
  const [typed, setTyped] = useState("");
  const repo = /github\.com\/([^/]+\/[^/]+)\//.exec(issue.url)?.[1] ?? "";
  const n = issueNumberOf(typed, repo);
  const bad = !!typed.trim() && (n === null || n === issue.number);
  return <View style={{ gap: 8, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: withAlpha(c.accent, 0.5), backgroundColor: withAlpha(c.accent, isLight(c) ? 0.04 : 0.08) }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Text style={t.label}>{`Close #${issue.number} as a duplicate of`}</Text>
      <TextInput autoFocus value={typed} onChangeText={setTyped} placeholder="#123 or a link" placeholderTextColor={c.foregroundMuted}
        onSubmitEditing={() => { if (n && !bad) onPick(n); }} onKeyPress={e => { if ((e.nativeEvent as { key: string }).key === "Escape") onCancel(); }}
        style={{ flex: 1, minWidth: 120, height: compact ? 40 : 30, paddingHorizontal: 10, borderRadius: 6, borderWidth: 1, borderColor: bad ? c.statusDanger : c.border, color: c.foreground, backgroundColor: c.surface0, fontSize: 13 }} />
      <Button theme={theme} compact={compact} kind="primary" title="Close" shortcut disabled={!n || bad} onPress={() => n && onPick(n)} />
    </View>
    {alike.length > 0 && <View style={{ gap: 2 }}>
      {alike.slice(0, 3).map((o, k) => <Pressable key={o.number} accessibilityRole="button" onPress={() => onPick(o.number)} style={s => ({ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 5, paddingHorizontal: 6, borderRadius: 6, backgroundColor: (s as { hovered?: boolean }).hovered ? c.surface2 : "transparent" })}>
        <Text style={{ width: 18, textAlign: "center", fontSize: 11, color: c.foregroundMuted, borderWidth: 1, borderColor: c.border, borderRadius: 4 }}>{String(k + 1)}</Text>
        <Text numberOfLines={1} style={[t.body, { flex: 1 }]}><Text style={{ color: c.foregroundMuted }}>{`#${o.number} `}</Text>{o.title}</Text>
      </Pressable>)}
    </View>}
    <Text style={t.small}>Enter closes it · Esc cancels · GitHub links the two issues</Text>
  </View>;
}

function ListSkeleton({ theme }: { theme: Theme }) {
  const c = theme.colors; const col = skeletonColor(c);
  return <AfterDelay><View accessibilityLabel="Reading the issues" style={{ gap: 6 }}>
    <Skeleton width={90} height={8} color={col} />
    <View style={{ borderWidth: 1, borderColor: quietLine(c), borderRadius: 10 }}>
      {[0.8, 0.6, 0.72, 0.5, 0.66].map((w, n) => <View key={n} style={{ padding: 12, gap: 8, borderTopWidth: n ? 1 : 0, borderTopColor: quietLine(c) }}>
        <Skeleton width={`${Math.round(w * 100)}%` as `${number}%`} height={10} color={col} /><Skeleton width={120} height={8} color={col} />
      </View>)}
    </View>
  </View></AfterDelay>;
}
function PaneSkeleton({ theme }: { theme: Theme }) {
  const col = skeletonColor(theme.colors);
  return <AfterDelay><View style={{ padding: 24, gap: 12 }}><Skeleton width={"60%"} height={14} color={col} /><Skeleton width={180} height={8} color={col} />
    <View style={{ flexDirection: "row", gap: 8 }}>{[110, 110, 100, 110, 130].map((w, n) => <Skeleton key={n} width={w} height={30} radius={6} color={col} />)}</View>
    {[1, 0.9, 0.95, 0.7].map((w, n) => <Skeleton key={n} width={`${w * 100}%` as `${number}%`} height={9} color={col} />)}</View></AfterDelay>;
}
function EmptyPane({ theme }: { theme: Theme }) {
  const c = theme.colors;
  return <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 24 }}>
    <Icon name="Inbox" size={22} color={c.foregroundMuted} />
    <Text style={text(c).body}>Inbox zero for issues.</Text>
    <Text style={text(c).meta}>New ones show here as they're opened.</Text>
  </View>;
}

