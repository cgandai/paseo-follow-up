import { Platform } from "react-native";
import { DEFAULT_LABEL_PALETTE, drawLabel, type LabelDoc, type LabelEl, type LabelPalette, type LabelRect } from "../shared/hover-title";
import { notice } from "./toast-store";

/**
 * Where an icon's long-press label shows (hoverTitle, invariant 1009). Never through the toast list: a label would take
 * an Undo's place at the limit, or be dropped behind three errors. Web: one element on the body, above every layer
 * (drawLabel). Native: the most recently mounted LabelHost draws it, and every Layer mounts one inside its Modal, so a
 * label in a dialog or the image viewer shows above it; with no host at all the host toast says it (notice). Either way
 * it stands against the control it names (`labelPlace`: under it, or above it with no room), never at the screen's foot.
 */
const SHOW_MS = 2500;
export const hosts: number[] = [];
let nextHost = 1;
/** A new host id (LabelHost). */
export const newHostId = () => nextHost++;
let current: { text: string; at: number; control: LabelRect | null } | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
export const emit = () => { for (const l of listeners) l(); };
export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

let palette: LabelPalette = DEFAULT_LABEL_PALETTE;
/** The leading ToastHost hands over its theme's colours (labelPalette), so the label is the theme's inverse. */
export function setLabelPalette(next: LabelPalette): void { palette = next; }

let onWeb: { el: LabelEl; text: string } | null = null;

/**
 * `control`: the pressed or hovered control's box in window coordinates, so the label stands against it. `stay`: a hover
 * label, up until hideLabel (the pointer left); a long-press label fades after SHOW_MS.
 */
export function showLabel(text: string, control: LabelRect | null = null, opts: { stay?: boolean } = {}): void {
  const doc = Platform.OS === "web" ? (globalThis as { document?: LabelDoc }).document : undefined;
  if (timer) clearTimeout(timer);
  timer = null;
  if (doc) {
    const el: LabelEl | null = drawLabel(doc, text, palette, control);
    if (el) {
      onWeb = { el, text };
      if (!opts.stay) timer = setTimeout(() => { el.style.opacity = "0"; if (onWeb?.el === el) onWeb = null; }, SHOW_MS);
      return;
    }
  }
  if (!hosts.length) { notice(text); return; }
  current = { text, at: Date.now(), control };
  emit();
  timer = setTimeout(() => { current = null; emit(); }, SHOW_MS);
}

/** Hides the web label if it still shows `text` (a control's hover ended), so it never hides another control's words. */
export function hideLabel(text: string): void {
  if (!onWeb || onWeb.text !== text) return;
  if (timer) clearTimeout(timer);
  timer = null;
  onWeb.el.style.opacity = "0";
  onWeb = null;
}

/** The label now and the host that draws it (tests). */
export const labelNow = () => ({ text: current?.text ?? null, control: current?.control ?? null, host: hosts.at(-1) ?? null });

/** The label the host draws, if it is the topmost host. */
export const shownFor = (id: number) => hosts.at(-1) === id ? current : null;
/** The current palette (LabelHost). */
export const labelPalette = () => palette;
