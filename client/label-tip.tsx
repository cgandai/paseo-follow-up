import { useEffect, useState, useSyncExternalStore } from "react";
import { Platform, View } from "react-native";
import { Text } from "./text";
import { DEFAULT_LABEL_PALETTE, drawLabel, type LabelDoc, type LabelEl, type LabelPalette } from "../shared/hover-title";
import { notice } from "./toast-store";

/**
 * Where an icon's long-press label shows (hoverTitle, invariant 1009). Never through the toast list: a label would take
 * an Undo's place at the limit, or be dropped behind three errors. Web: one element on the body, above every layer
 * (drawLabel). Native: the most recently mounted LabelHost draws it, and every Layer mounts one inside its Modal, so a
 * label in a dialog or the image viewer shows above it; with no host at all the host toast says it (notice).
 */
const SHOW_MS = 2500;
const hosts: number[] = [];
let nextHost = 1;
let current: { text: string; at: number } | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

let palette: LabelPalette = DEFAULT_LABEL_PALETTE;
/** The leading ToastHost hands over its theme's colours (labelPalette), so the label is the theme's inverse. */
export function setLabelPalette(next: LabelPalette): void { palette = next; }

export function showLabel(text: string): void {
  const doc = Platform.OS === "web" ? (globalThis as { document?: LabelDoc }).document : undefined;
  if (timer) clearTimeout(timer);
  if (doc) {
    const el: LabelEl | null = drawLabel(doc, text, palette);
    if (el) { timer = setTimeout(() => { el.style.opacity = "0"; }, SHOW_MS); return; }
  }
  if (!hosts.length) { notice(text); return; }
  current = { text, at: Date.now() };
  emit();
  timer = setTimeout(() => { current = null; emit(); }, SHOW_MS);
}

/** The label now and the host that draws it (tests). */
export const labelNow = () => ({ text: current?.text ?? null, host: hosts.at(-1) ?? null });

/** Draws the long-press label on native when it is the topmost host. Mounted in Layer and beside every ToastHost. */
export function LabelHost() {
  const [id] = useState(() => nextHost++);
  useEffect(() => { hosts.push(id); emit(); return () => { hosts.splice(hosts.indexOf(id), 1); emit(); }; }, [id]);
  const text = useSyncExternalStore(subscribe, () => hosts.at(-1) === id ? current?.text ?? null : null, () => null);
  if (Platform.OS === "web" || !text) return null;
  return <View pointerEvents="none" accessibilityLiveRegion="polite" style={{ position: "absolute", left: 16, right: 16, bottom: 32, alignItems: "center", zIndex: 1000 }}>
    <View style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: palette.fill, borderWidth: 1, borderColor: palette.border,
      shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 20, shadowOffset: { width: 0, height: 6 }, elevation: 8 }}>
      <Text style={{ color: palette.text, fontSize: 13, fontWeight: "500", textAlign: "center" }}>{text}</Text>
    </View>
  </View>;
}
