import type { Ref } from "react";
import { Platform } from "react-native";
import { applyTitle, wireHoverLabel, type HoverNode, type LabelRect } from "../shared/hover-title";
import { hideLabel, showLabel } from "./label-store";

/**
 * Invariant 1009 (`an-icon-says-what-it-is`): an icon-only control says what it is on hover. Spread it on the control,
 * `<Pressable {...hoverTitle(label)} accessibilityLabel={label} …>`: on the web Follow-up draws the text against the
 * control while a pointer rests on it or it has keyboard focus (wireHoverLabel; never a native `title`, which Paseo's
 * desktop window doesn't draw: 2026-12-21, the Assistant's source icons "show nothing" on hover), and a long-press shows the
 * same text (showLabel: above any dialog, never in the toast list) where there is no hover (phones, touch screens). Not a hook, so it works in a list's map and
 * in a row helper. Nothing is drawn or taken away on hover, so it can never hide a control under the pointer
 * (invariant 287). `outer`: a ref the control already has (a dialog's Close that takes focus), filled as well; a
 * control with its own onLongPress sets it after the spread. `tests/icon-hover-label.test.ts` fails on an icon-only
 * pressable in client/ without it.
 */
export function hoverTitle<T = unknown>(text: string | null | undefined, outer?: Ref<T>): { ref: (node: unknown) => void; onLongPress?: () => void } {
  let held: unknown = null;
  let unwire: (() => void) | null = null;
  const t = text?.trim();
  const ref = (node: unknown) => {
    unwire?.(); unwire = null;
    held = node;
    if (typeof outer === "function") outer(node as T);
    else if (outer && typeof outer === "object") (outer as { current: unknown }).current = node;
    if (Platform.OS !== "web") return;
    applyTitle(node as HoverNode | null, text);
    if (node && t) unwire = wireHoverLabel(node as HoverNode, t, (words, box) => showLabel(words, box, { stay: true }), hideLabel);
  };
  // An onLongPress, even an empty one, makes a held press skip onPress. So none without words (a labeled button), and
  // none where there is hover (a held click on Close still closes); decided when the control renders. The label stands
  // against the pressed control (labelPlace), so it reads as that control's.
  (ref as Marked)[HOVER_TEXT] = t || undefined;
  if (!t || !noHover()) return { ref };
  const onLongPress = () => boxOf(held, box => showLabel(t, box));
  (onLongPress as Marked)[LABEL_PRESS] = true;
  return { ref, onLongPress };
}

const noHover = () => Platform.OS !== "web" || !!(globalThis as { matchMedia?(q: string): { matches: boolean } }).matchMedia?.("(hover: none)")?.matches;

type Boxed = { getBoundingClientRect?(): { left: number; top: number; right: number; bottom: number }; measureInWindow?(cb: (x: number, y: number, w: number, h: number) => void): void };
/** A control's box in window coordinates: the DOM's on the web, measureInWindow on native; null when neither answers. */
export function boxOf(node: unknown, then: (box: LabelRect | null) => void): void {
  const n = node as Boxed | null;
  const r = n?.getBoundingClientRect?.();
  if (r) { then({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }); return; }
  if (n?.measureInWindow) { n.measureInWindow((x, y, w, h) => then({ left: x, top: y, right: x + w, bottom: y + h })); return; }
  then(null);
}

const HOVER_TEXT = Symbol("hoverText");
const LABEL_PRESS = Symbol("labelPress");
type Marked = { [HOVER_TEXT]?: string; [LABEL_PRESS]?: true };
/** The words a hoverTitle ref carries (an icon-only control's label), so a hint can follow them (client/text.tsx). */
export const hoverTextOf = (ref: unknown): string | undefined => typeof ref === "function" ? (ref as Marked)[HOVER_TEXT] : undefined;
/** Whether a long-press handler is hoverTitle's own label, which a hint's label may replace (not the control's own). */
export const isLabelPress = (f: unknown): boolean => typeof f === "function" && !!(f as Marked)[LABEL_PRESS];
