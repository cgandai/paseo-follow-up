import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cornerCountBoxes, cornerCountLayout } from "../shared/sidebar-rows";

/**
 * A count on a one-row button never covers the button's icon (invariant 1097, `a-count-never-covers-its-icon`). 2026-12-20, the
 * developer: "The pull requests page icon is blocked from view when there are PRs to review, make sure the icons are
 * always seen". The count sat on the icon's corner and, at two digits, over the whole 15 px icon. Now it sits beside
 * the icon, raised to its top-right corner, and the button widens by the count. The harness scene
 * `scripts/shots/corner-count.mjs` measures the same in the browser.
 */
type Box = { x: number; y: number; w: number; h: number };
const crosses = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const inside = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
// 2026-12-20, the developer on the first fix: "the number badge should be a bit above the icon itself, so it's
// understandable that its from that page, but not too much". The count is a raised superscript on its own icon.
// The widest each count draws at its font: 1, 10 and 99+ (no count is drawn wider; more than 99 reads 99+).
const WIDTHS = { "1": 14, "10": 18, "99+": 26 } as const;

for (const size of ["desktop", "phone", "preview"] as const) for (const [text, width] of Object.entries(WIDTHS)) {
  test(`a count "${text}" on a ${size} button: beside its icon, inside its button`, () => {
    const l = cornerCountLayout(size);
    const b = cornerCountBoxes(l, width);
    assert.ok(!crosses(b.count, b.glyph), `the count ${JSON.stringify(b.count)} covers the icon ${JSON.stringify(b.glyph)}`);
    assert.ok(inside(b.count, b.button), "the count stays inside its button: the host clips the sidebar row, and a count outside it would reach the next button");
    assert.ok(inside(b.glyph, b.button), "the icon stays inside its button");
    assert.equal(b.count.x, b.glyph.x + b.glyph.w, "the count starts where the icon ends: attached to its own icon");
    assert.equal(b.count.y + b.count.h / 2, b.glyph.y, "the count's middle sits on the icon's top line: half of it raised above the icon");
    assert.ok(b.button.h === l.button && b.button.w >= l.button, "the button keeps its height and its tap size");
  });
}

test("a button without a count is its square size, the icon centred", () => {
  for (const size of ["desktop", "phone", "preview"] as const) {
    const l = cornerCountLayout(size);
    assert.equal(l.inset * 2 + l.glyph, l.button);
  }
});

test("every button with a count draws through the one layout, never a count laid over its icon", () => {
  const root = join(import.meta.dirname, "..");
  for (const f of ["client/one-row.tsx", "client/sidebar-rows.tsx"]) {
    const src = readFileSync(join(root, f), "utf8");
    assert.match(src, /cornerCountLayout\(/, `${f} places its counts with cornerCountLayout`);
    assert.doesNotMatch(src, /position: "absolute", top: -\d+, right: -\d+/, `${f} lays a count over a glyph's corner`);
  }
});
