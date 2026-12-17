/**
 * The DOM side of client/hover-title.ts (an icon-only control says what it is on hover), pure so it is tested without a
 * renderer: a control's text becomes its node's `title`; no text takes the title away, so a stale one never lingers.
 */
export type TitleNode = { setAttribute?(k: string, v: string): void; removeAttribute?(k: string): void; getAttribute?(k: string): string | null };

export function applyTitle(node: TitleNode | null | undefined, text: string | null | undefined): void {
  if (!node) return;
  const t = text?.trim();
  if (t) { if (node.getAttribute?.("title") !== t) node.setAttribute?.("title", t); }
  else node.removeAttribute?.("title");
}
