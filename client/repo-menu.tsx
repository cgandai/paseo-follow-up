import { useEffect, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { moveFocus } from "../shared/row-menu";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text } from "./text";
import { FloatingSurface } from "./floating-surface";
import { MenuItemContent, menuItemRow } from "./menu-item";
import { focusRing, text, type Theme } from "./kit";

const hovered = (s: unknown) => !!(s as { hovered?: boolean }).hovered;
const focused = (s: unknown) => !!(s as { focused?: boolean }).focused;
type Focusable = { focus?(): void } | null;
type KeyEvent = { key: string; shiftKey?: boolean; preventDefault(): void; stopPropagation(): void };
const doc = () => (globalThis as { document?: { activeElement?: unknown; addEventListener(t: string, f: (e: KeyEvent) => void, c?: boolean): void; removeEventListener(t: string, f: (e: KeyEvent) => void, c?: boolean): void } }).document;

/** One choice: the repository, and a quiet word after it ("paused"). */
export type RepoChoice = { value: string; note?: string };

/**
 * The Pull requests page's repository picker, for the list's filter and the Stats view (invariant 421,
 * `a-chevron-opens-its-list`): a button showing the current repository with a chevron that opens a menu of every
 * choice, the current one checked. Opening it picks nothing; a pick sets the value and closes the menu, and Escape or a
 * click outside closes it unchanged. `all` names the "every repository" choice (null) where there is one.
 */
export function RepoMenu({ theme, compact, value, all, choices, onPick, icon = "Folder" }: {
  theme: Theme; compact: boolean; value: string | null; all?: string; choices: readonly RepoChoice[];
  onPick: (value: string | null) => void; icon?: string;
}) {
  const c = theme.colors; const t = text(c, compact);
  const [open, setOpen] = useState(false);
  const shown = value ?? all ?? "";
  const note = choices.find(x => x.value === value)?.note;
  const button = useRef<Focusable>(null);
  const nodes = useRef<Focusable[]>([]);
  const values: (string | null)[] = [...(all !== undefined ? [null] : []), ...choices.map(x => x.value)];
  const close = (refocus = true) => { setOpen(false); if (refocus) setTimeout(() => button.current?.focus?.(), 0); };
  const pick = (v: string | null) => { close(); if (v !== value) onPick(v); };
  // The keyboard, as the row menu's (invariant 421): the current choice takes focus on open, the arrows, Home and End
  // move, Enter or Space picks, Escape closes back to the button and Tab closes. Keys go no further while it's open.
  useEffect(() => {
    if (!open || Platform.OS !== "web") return;
    const d = doc();
    setTimeout(() => nodes.current[Math.max(0, values.indexOf(value))]?.focus?.(), 0);
    const onKey = (e: KeyEvent) => {
      const at = nodes.current.findIndex(n => n && n === d?.activeElement);
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (e.key === "Tab") { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) { e.preventDefault(); e.stopPropagation(); nodes.current[moveFocus(at, values.length, e.key)]?.focus?.(); return; }
      if ((e.key === "Enter" || e.key === " ") && at >= 0) { e.preventDefault(); e.stopPropagation(); pick(values[at]!); return; }
      if (e.key.length === 1) e.stopPropagation(); // the page's own letter keys stay quiet behind the menu
    };
    d?.addEventListener("keydown", onKey, true);
    return () => d?.removeEventListener("keydown", onKey, true);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const item = (key: string, v: string | null, label: string, hint?: string) => {
    const on = v === value;
    const index = values.indexOf(v);
    return <Pressable key={key} ref={(n: unknown) => { nodes.current[index] = n as Focusable; }} accessibilityRole="menuitem" accessibilityState={{ selected: on }} onPress={() => pick(v)}
      style={state => ({ ...menuItemRow(compact), ...focusRing(focused(state), c), minHeight: compact ? 48 : 34, paddingHorizontal: compact ? 12 : 10, borderRadius: 6, backgroundColor: hovered(state) ? c.surface2 : "transparent" })}>
      <MenuItemContent theme={theme} touch={compact} glyph={on ? "Check" : null} label={label} trailing={hint ? <Text style={t.meta}>{hint}</Text> : undefined} />
    </Pressable>;
  };
  // One repository and no "every repository" choice: nothing to pick, so it's named, not a button.
  if (all === undefined && choices.length <= 1) return <View accessibilityLabel={`Repository: ${shown}${note ? `, ${note}` : ""}`} style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: compact ? 44 : 30, flexShrink: 1, minWidth: 0 }}>
    <Icon name={icon as never} size={13} color={c.foregroundMuted} />
    <Text numberOfLines={1} style={[t.body, { flexShrink: 1 }]}>{shown}</Text>
    {!!note && <Text style={t.meta}>{note}</Text>}
  </View>;
  return <View style={{ position: "relative", alignSelf: "flex-start", flexShrink: 1, minWidth: 0 }}>
    <Pressable ref={(n: unknown) => { button.current = n as Focusable; }} accessibilityRole="button" accessibilityLabel={`Repository: ${shown}${note ? `, ${note}` : ""}`} accessibilityHint="Opens the list of repositories"
      aria-expanded={open} accessibilityState={{ expanded: open }} onPress={() => setOpen(o => !o)}
      style={state => ({ ...focusRing(focused(state), c), flexDirection: "row", alignItems: "center", gap: 6, minHeight: compact ? 44 : 30, paddingHorizontal: 10, borderRadius: 6, borderWidth: 1, borderColor: c.border, backgroundColor: open || hovered(state) ? c.surface1 : "transparent" })}>
      <Icon name={icon as never} size={13} color={c.foregroundMuted} />
      <Text numberOfLines={1} style={[t.body, { flexShrink: 1 }]}>{shown}</Text>
      {!!note && <Text style={t.meta}>{note}</Text>}
      <Icon name="ChevronDown" size={12} color={c.foregroundMuted} />
    </Pressable>
    {open && <FloatingSurface role="menu" label="Repository" width={compact ? 300 : 260} onClose={() => close()} dismissOnEscape={false}
      style={{ padding: 4, maxHeight: 420, borderRadius: 8, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 8 }}>
      {all !== undefined && item("all", null, all)}
      {all !== undefined && <View style={{ height: 1, backgroundColor: c.border, marginVertical: 4 }} />}
      {choices.map(x => item(x.value, x.value, x.value, x.note))}
    </FloatingSurface>}
  </View>;
}
