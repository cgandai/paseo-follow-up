import { useEffect, useRef, useState } from "react";
import { AppState, Platform, View } from "react-native";
import { Icon, copyText } from "@getpaseo/plugin/client/ui";
import { useRoutedRpc as useRpc } from "./fleet";
import { useText } from "./i18n";
import { Pressable, Text } from "./text";
import { Spinner } from "./motion";
import { text } from "./kit";
import { readable } from "./theme";
import { notice } from "./toast-store";
import { secretRevealRpc } from "../shared/contracts";
import type { SecretBlock } from "../shared/cards";
import type { BlockCtx } from "./card-blocks";

/**
 * A secret the agent gave the developer (docs/cards.md#a-secret, invariant 1020): the name, "hidden" under it, an eye and
 * Copy. Both read the value through `follow.secret-reveal` from the agent's host at that moment (routed there with the
 * fleet, invariant 903). The value lives only in this component's state while it shows: never a query cache, a draft or
 * storage. It hides again when the block scrolls out of view (web), when the app leaves the foreground, and on unmount.
 * After the store's lifetime the block reads "Expired".
 */
const mono = Platform.select({ ios: "Menlo", android: "monospace", default: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" });
const wrapAnywhere: object = Platform.OS === "web" ? { overflowWrap: "anywhere" } : {};
type Hover = { hovered?: boolean; pressed?: boolean };

export function SecretBlockView({ block, ctx }: { block: SecretBlock; ctx: BlockCtx }) {
  const c = ctx.theme.colors; const t = text(c, ctx.compact);
  const tr = useText();
  const reveal = useRpc(secretRevealRpc);
  const [value, setValue] = useState<string | null>(null);
  const [busy, setBusy] = useState<"show" | "copy" | null>(null);
  const [expired, setExpired] = useState(!!block.expired);
  const [error, setError] = useState<string | null>(null);
  const node = useRef<View>(null);
  useEffect(() => setExpired(!!block.expired), [block.expired]);
  // Out of sight, out of the screen: hidden again when the block leaves the viewport or the app the foreground.
  useEffect(() => {
    if (value === null) return;
    const away = (() => { try { return AppState.addEventListener("change", s => { if (s !== "active") setValue(null); }); } catch { return null; } })();
    const el = node.current as unknown as { nodeType?: number } | null;
    type Observer = { observe(el: unknown): void; disconnect(): void };
    const IO = (globalThis as { IntersectionObserver?: new (cb: (entries: { isIntersecting: boolean }[]) => void) => Observer }).IntersectionObserver;
    const watch = Platform.OS === "web" && IO && el && typeof el.nodeType === "number"
      ? new IO(entries => { if (entries.every(e => !e.isIntersecting)) setValue(null); }) : null;
    if (watch && el) watch.observe(el);
    return () => { away?.remove(); watch?.disconnect(); };
  }, [value !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  const read = async (why: "show" | "copy") => {
    if (!ctx.cardId || busy) return;
    setBusy(why); setError(null);
    try {
      const out = await reveal({ workspaceId: ctx.workspaceId, card: ctx.cardId, block: block.id });
      if (out.state === "expired") { setExpired(true); setValue(null); return; }
      if (why === "show") setValue(out.value);
      else await copyText(out.value).then(() => notice(tr("cards.secret.copied", { name: block.name })));
    } catch (e) {
      setError(tr("cards.secret.failed", { name: block.name, why: e instanceof Error ? e.message : String(e) }));
    } finally { setBusy(null); }
  };

  const shown = value !== null;
  const button = (icon: string, label: string, onPress: () => void, word?: string, spinning?: boolean) =>
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={!!busy} hitSlop={ctx.compact ? 0 : 4}
      style={(s: Hover) => ({ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, minWidth: ctx.compact ? 44 : 28, minHeight: ctx.compact ? 44 : 28, paddingHorizontal: word ? 9 : 0, borderRadius: 6, borderWidth: 1, borderColor: c.border, backgroundColor: s.pressed ? c.surface2 : s.hovered ? c.surface1 : "transparent", opacity: busy && !spinning ? 0.6 : 1 })}>
      {spinning ? <Spinner color={c.foregroundMuted} size={13} label={tr("cards.secret.reading", { name: block.name })} /> : <Icon name={icon as never} size={14} color={c.foreground} />}
      {!!word && <Text style={[t.meta, { color: c.foreground, fontWeight: "600" }]}>{word}</Text>}
    </Pressable>;

  return <View ref={node} style={{ gap: 6 }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <View style={{ width: 28, height: 28, borderRadius: 7, backgroundColor: c.surface2, alignItems: "center", justifyContent: "center" }}>
        <Icon name="KeyRound" size={14} color={expired ? c.foregroundMuted : c.foreground} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[{ fontFamily: mono, fontSize: ctx.compact ? 13 : 12, lineHeight: 17, color: expired ? c.foregroundMuted : c.foreground, fontWeight: "600" }, wrapAnywhere]}>{block.name}</Text>
        {(expired || !shown) && <Text style={[t.small, expired ? { color: readable(c.statusWarning, c), fontWeight: "600" } : null]}>{expired ? tr("cards.secret.expired") : tr("cards.secret.hidden")}</Text>}
      </View>
      {!expired && <View style={{ flexDirection: "row", gap: 6, flexShrink: 0 }}>
        {button(shown ? "EyeOff" : "Eye", tr(shown ? "cards.secret.hide" : "cards.secret.reveal", { name: block.name }), () => shown ? setValue(null) : void read("show"), undefined, busy === "show")}
        {button("Copy", tr("cards.secret.copyLabel", { name: block.name }), () => void read("copy"), ctx.width >= 480 ? tr("cards.secret.copy") : undefined, busy === "copy")}
      </View>}
    </View>
    {shown && <View style={{ borderRadius: 6, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1, paddingHorizontal: 10, paddingVertical: 8 }}>
      <Text selectable style={[{ fontFamily: mono, fontSize: ctx.compact ? 13 : 12, lineHeight: 18, color: c.foreground }, wrapAnywhere]}>{value}</Text>
    </View>}
    {expired && <Text style={t.meta}>{tr("cards.secret.expiredHint")}</Text>}
    {!!error && <Text accessibilityRole="alert" style={[t.meta, { color: readable(c.statusDanger, c) }]}>{error}</Text>}
  </View>;
}
