import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { decorateText, INLINE_DECORATORS_KEY, type InlineDecorator } from "../client/inline-decorators";

// Another plugin (gh-refs) registers without importing Follow-up: straight on the shared registry, created by
// whichever side loads first. These tests register the same way.
type Registry = { decorators: Map<string, InlineDecorator>; version: number; listeners: Set<() => void> };
function external(): Registry {
  const g = globalThis as unknown as Record<symbol, Registry | undefined>;
  return (g[Symbol.for(INLINE_DECORATORS_KEY)] ??= { decorators: new Map(), version: 0, listeners: new Set() });
}
function register(d: InlineDecorator): () => void {
  const r = external(); r.decorators.set(d.id, d); r.version++; for (const l of r.listeners) l();
  return () => { r.decorators.delete(d.id); r.version++; for (const l of r.listeners) l(); };
}

/** Splits out every `#<n>` as a node, like gh-refs' issue pills. */
const hashes: InlineDecorator = {
  id: "hashes",
  decorate(text) {
    const out: (string | { node: string; text: string })[] = [];
    let last = 0;
    for (const m of text.matchAll(/#\d+/g)) {
      if (m.index! > last) out.push(text.slice(last, m.index));
      out.push({ node: `pill(${m[0]})`, text: m[0] });
      last = m.index! + m[0].length;
    }
    if (!out.some(p => typeof p !== "string")) return null;
    if (last < text.length) out.push(text.slice(last));
    return out;
  },
};

test("with no decorator registered, text is left to RichText's own path", () => {
  assert.equal(decorateText("I checked #2896 and #3045", { workspaceId: null, colors: null }), null);
});

test("a decorator registered on the shared registry draws its nodes in place of words", () => {
  const off = register(hashes);
  try {
    const pieces = decorateText("I checked #2896, #3045 and Slack", { workspaceId: "w1", colors: null });
    assert.deepEqual(pieces, ["I checked ", { node: "pill(#2896)", text: "#2896" }, ", ", { node: "pill(#3045)", text: "#3045" }, " and Slack"]);
    assert.equal(decorateText("nothing to draw", { workspaceId: "w1", colors: null }), null);
  } finally { off(); }
});

test("the scope reaches the decorator, and a later decorator only sees the words an earlier one left", () => {
  const seen: { text: string; ws: string | null }[] = [];
  const offA = register(hashes);
  const offB = register({ id: "spy", decorate(text, scope) { seen.push({ text, ws: scope.workspaceId }); return null; } });
  try {
    decorateText("see #12 now", { workspaceId: "wks_1", colors: null });
    assert.deepEqual(seen, [{ text: "see ", ws: "wks_1" }, { text: " now", ws: "wks_1" }]);
  } finally { offB(); offA(); }
});

test("a decorator that throws leaves its words as they were", () => {
  const off = register({ id: "boom", decorate() { throw new Error("boom"); } });
  try { assert.equal(decorateText("see #12", { workspaceId: null, colors: null }), null); } finally { off(); }
});

test("RichText decorates both its Markdown spans and its plain text, never code, `plain` rows or search hits", async () => {
  const src = await readFile(new URL("../client/rich-text.tsx", import.meta.url), "utf8");
  assert.match(src, /const pieces = s\.code \|\| mark \? null : decorate\(s\.text\);/);
  assert.match(src, /const pieces = plain \|\| marks\?\.ranges\.length \? null : decorate\(children \?\? ""\);/);
});

test("a node drawn as a function gets Follow-up's own drawing of its words, and a throw falls back to it", async () => {
  const { drawPiece, DecoratorBoundary } = await import("../client/inline-decorators");
  const fallback = "linked(#12)";
  const drawn = drawPiece({ node: (f) => (f === fallback ? "pill-or-fallback" : "wrong"), text: "#12" }, fallback) as { type: unknown; props: { fallback: unknown; children: unknown } };
  assert.equal(drawn.type, DecoratorBoundary);
  assert.equal(drawn.props.fallback, fallback);
  assert.equal(drawn.props.children, "pill-or-fallback");
  const thrown = drawPiece({ node: () => { throw new Error("boom"); }, text: "#12" }, fallback) as { props: { children: unknown } };
  assert.equal(thrown.props.children, fallback);
  // A node that throws while React draws it: the boundary swaps in the fallback.
  assert.deepEqual(DecoratorBoundary.getDerivedStateFromError(), { failed: true });
});
