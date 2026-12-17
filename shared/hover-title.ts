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

/** The DOM a long-press label needs: a body to hang one element on, last, so it sits above every open layer. */
export type LabelEl = { id: string; textContent: string | null; style: { cssText: string; opacity: string }; setAttribute(name: string, value: string): void };
export type LabelDoc = { getElementById(id: string): LabelEl | null; createElement(tag: string): LabelEl; body: { appendChild(el: LabelEl): unknown } | null };

export const LABEL_ID = "follow-up-label-tip";
const LABEL_CSS = "position:fixed;left:50%;bottom:calc(24px + env(safe-area-inset-bottom));transform:translateX(-50%);" +
  "max-width:calc(100vw - 32px);box-sizing:border-box;padding:8px 12px;border-radius:8px;background:rgba(24,24,27,.94);" +
  "color:#fafafa;font:500 13px/1.35 system-ui,-apple-system,sans-serif;text-align:center;z-index:2147483647;" +
  "pointer-events:none;transition:opacity .15s;";

/**
 * Draws a long-press label on the web: one element of its own, appended to the end of the body each time, so it is
 * above any dialog or viewer (a React Native Modal portals to the body too) and outside the clipped root a surface
 * sits in. It is not a toast, so it never takes a toast's place (an Undo stays) and is never dropped at the toast
 * limit. Returns the element, so the caller can fade it out.
 */
export function drawLabel(doc: LabelDoc, text: string): LabelEl | null {
  if (!doc.body) return null;
  const el = doc.getElementById(LABEL_ID) ?? doc.createElement("div");
  el.id = LABEL_ID;
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  el.style.cssText = LABEL_CSS;
  el.textContent = text;
  el.style.opacity = "1";
  doc.body.appendChild(el);
  return el;
}
