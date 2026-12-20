/**
 * The one way display text is cut to a length (invariant `a-display-cut-ends-at-a-word`). A cut ends at a word,
 * never inside one, and says so with "…", so a reader never takes a prefix for the whole. Text that fits comes back
 * unchanged. Where text is only drawn, keep it whole and let the screen clamp it (`numberOfLines`); use this only
 * where a length cap is really needed (a stored field, a GitHub title, a Telegram button).
 *
 * 2026-12-20, the developer: "you had your "needs you" item title cut off btw". A task's title went onto its
 * Needs-you card cut by a bare slice at 120 characters: "… find the real cause, name i".
 */
export const ELLIPSIS = "…";

export function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max <= 1) return ELLIPSIS.slice(0, max);
  let head = text.slice(0, max - 1);
  // Never split a surrogate pair (an emoji) in two.
  if (/[\uD800-\uDBFF]$/.test(head)) head = head.slice(0, -1);
  // A cut that lands right before a space or at a word's end keeps that word whole.
  const atBoundary = /\s/.test(text.charAt(head.length));
  const space = head.search(/\s\S*$/);
  const cut = atBoundary ? head : space > max / 2 ? head.slice(0, space) : head;
  return `${cut.replace(/[\s,;:.\u2013\u2014-]+$/, "")}${ELLIPSIS}`;
}
