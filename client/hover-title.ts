import type { Ref } from "react";
import { Platform } from "react-native";
import { applyTitle, type TitleNode } from "../shared/hover-title";
import { showLabel } from "./label-tip";

/**
 * Invariant 1009 (`an-icon-says-what-it-is`): an icon-only control says what it is on hover. Spread it on the control,
 * `<Pressable {...hoverTitle(label)} accessibilityLabel={label} …>`: the text becomes the node's DOM `title` on desktop
 * (React Native Web drops a `title` prop on a Pressable or View, so it is set on the node), and a long-press shows the
 * same text (showLabel: above any dialog, never in the toast list) where there is no hover (phones, touch screens). Not a hook, so it works in a list's map and
 * in a row helper. Nothing is drawn or taken away on hover, so it can never hide a control under the pointer
 * (invariant 287). `outer`: a ref the control already has (a dialog's Close that takes focus), filled as well; a
 * control with its own onLongPress sets it after the spread. `tests/icon-hover-label.test.ts` fails on an icon-only
 * pressable in client/ without it.
 */
export function hoverTitle<T = unknown>(text: string | null | undefined, outer?: Ref<T>): { ref: (node: unknown) => void; onLongPress?: () => void } {
  const ref = (node: unknown) => {
    if (typeof outer === "function") outer(node as T);
    else if (outer && typeof outer === "object") (outer as { current: unknown }).current = node;
    if (Platform.OS === "web") applyTitle(node as TitleNode | null, text);
  };
  const t = text?.trim();
  // No words, no handler: an onLongPress, even an empty one, makes a held press skip onPress (a labeled button).
  return t ? { ref, onLongPress: () => { if (noHover()) showLabel(t); } } : { ref };
}

const noHover = () => Platform.OS !== "web" || !!(globalThis as { matchMedia?(q: string): { matches: boolean } }).matchMedia?.("(hover: none)")?.matches;
