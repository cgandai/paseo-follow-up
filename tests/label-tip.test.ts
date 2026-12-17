/**
 * Invariant 1009: an icon's long-press label shows above any dialog and never goes through the toast list (an Undo
 * keeps its place; three errors don't swallow the label). A control with words gets no onLongPress, since even an
 * empty one makes a held press skip onPress.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { drawLabel, LABEL_ID, labelPalette, type LabelDoc, type LabelEl } from "../shared/hover-title";

register("./support/native/hooks.mjs", import.meta.url);

function fakeDoc() {
  const order: LabelEl[] = [];
  const els = new Map<string, LabelEl>();
  const doc: LabelDoc = {
    getElementById: id => els.get(id) ?? null,
    createElement: () => {
      const el: LabelEl = { id: "", textContent: null, style: { cssText: "", opacity: "" }, setAttribute() {} };
      return el;
    },
    body: { appendChild: el => { const i = order.indexOf(el); if (i >= 0) order.splice(i, 1); order.push(el); els.set(el.id, el); } },
  };
  return { doc, order, other: (o: LabelEl) => order.push(o) };
}

test("web: the label is one element appended last on the body, above any layer opened before it", () => {
  const { doc, order, other } = fakeDoc();
  drawLabel(doc, "Close image");
  other({ id: "modal-portal", textContent: null, style: { cssText: "", opacity: "" }, setAttribute() {} });
  const el = drawLabel(doc, "Remove fernwick.png")!;
  assert.equal(order.at(-1), el);
  assert.equal(order.filter(e => e.id === LABEL_ID).length, 1);
  assert.equal(el.textContent, "Remove fernwick.png");
  assert.match(el.style.cssText, /position:fixed/);
  assert.match(el.style.cssText, /pointer-events:none/);
});

test("a control with words gets no long-press handler; an icon-only one does", async () => {
  const { hoverTitle } = await import("../client/hover-title");
  assert.ok(!("onLongPress" in hoverTitle(null)));
  assert.ok(!("onLongPress" in hoverTitle("   ")));
  assert.equal(typeof hoverTitle("Read the marsh log again").onLongPress, "function");
});

test("native: a long-press label never enters the toast list, so an Undo keeps its place", async () => {
  const { hoverTitle } = await import("../client/hover-title");
  const { pushToast, toastsNow } = await import("../client/toast-store");
  const { labelNow } = await import("../client/label-tip");
  pushToast("error", "Couldn't read heronfield");
  pushToast("error", "Couldn't read lanternby");
  pushToast("success", "Archived 3 rows", [{ kind: "undo", label: "Undo", onPress() {} }]);
  const before = toastsNow().map(t => t.id);
  hoverTitle("Close image").onLongPress!();
  assert.deepEqual(toastsNow().map(t => t.id), before);
  assert.equal(labelNow().host, null);
});

test("the label is the theme's inverse: a solid fill, a border and a shadow, never translucent", () => {
  const { doc } = fakeDoc();
  const dark = labelPalette({ foreground: "#ececef", surface0: "#161618", border: "#2e2e33" });
  const el = drawLabel(doc, "Close image", dark)!;
  assert.match(el.style.cssText, /background:#ececef;/);
  assert.match(el.style.cssText, /color:#161618;/);
  assert.match(el.style.cssText, /border:1px solid #2e2e33;/);
  assert.match(el.style.cssText, /box-shadow:[^;]+;/);
  assert.doesNotMatch(drawLabel(doc, "Clear")!.style.cssText, /background:rgba/);
});
