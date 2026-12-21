// the-time-outranks-every-floor (invariant 34 at every Interface size): a desktop Home row's floors (the title's, the
// line's, the running mark's, the rail's "+N") are sized to text, so a larger Interface size grows them. Each one gives
// way once the row lacks room, so together they never run onto the time. 2026-12-21, rowchips at Interface size 18,
// list 320: "Search filters" drew title 103 + "Permission" 74 + the mark 27 + "+2" 24 + gaps 40 = 268 px in 224, and
// "Push settings" (beside "Until tomorrow 09:00") title 103 + "+1" 24 + gaps 20 = 147 px in 112: "+N" over the time.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import * as home from "../shared/home";

const h = home as typeof home & Record<string, any>;
/** A CSS min()/max() width from shared/home.ts, resolved in a box `w` px wide. */
const resolve = (css: string | number, w: number): number => typeof css === "number" ? css :
  Function(`return ${css.replace(/(\d+(?:\.\d+)?)%/g, (_, p) => String(Number(p) / 100 * w)).replace(/px/g, "").replace(/\b(min|max)\(/g, "Math.$1(")}`)() as number;
/** Paseo's rounding of a written size at a ratio (client/type-scale.tsx scaleSize). */
const scaled = (size: number, k: number) => k === 1 ? size : Math.max(1, Math.round(size * k));

// The rows from the 2026-12-21 render, plus one with every part (word, mark, Read) and a long title.
const ROWS = [
  { title: "Search filters", word: "Permission", line: "Accept or deny: Run the staging migration", mark: "1 running", hidden: 2, read: false },
  { title: "Push settings", word: null, line: "Decision · Default for new accounts", mark: null, hidden: 1, read: false },
  { title: "acme-order-export-to-the-warehouse", word: "Merged", line: "Order export runs nightly at 01:00", mark: "2 running", hidden: 3, read: true },
];

for (const base of [14, 18, 21]) test(`at Interface size ${base} a row's floors fit beside the time, down to what can't give way`, () => {
  assert.equal(typeof h.titleFloorCss, "function", "the title's floor gives way as CSS (titleFloorCss)");
  assert.equal(typeof h.morePx, "function", "the \"+N\" count's width is shared (morePx)");
  const k = base / 14;
  for (const r of ROWS) {
    const parts = { word: r.word, mark: r.mark, rail: true, sendNow: false, read: r.read };
    const reserve = (mark: string | null) => h.rowReserve({ title: r.title, ...parts, mark }, k);
    const leaves = h.titleLeaves(parts, k);
    // What can't give way, as drawn: the word (about 6 px a character at 12 px: 5.75 measured, "Permission" at 74 px at Interface size 18), the mark's spinner, "+N", Read, and
    // the row's 10 px gaps around the line (always there, if empty) and each part.
    const word = r.word ? Math.ceil(r.word.length * 6 * k) : 0;
    const more = h.morePx(r.hidden, k);
    const drawnMore = 6 + Math.ceil((1 + String(r.hidden).length) * 6.4 * scaled(11, k) / 11);
    assert.ok(more >= drawnMore, `size ${base}: "+${r.hidden}" keeps ${more} px for the ${drawnMore} it draws`);
    // The row's 10 px gaps, as drawn: the line takes back the one after a word (-10), and the mark sits 6 px in.
    const gaps = 10 * (1 + (r.mark ? 1 : 0) + 1 + (r.read ? 1 : 0)) - (r.mark ? 6 : 0);
    const pill = r.read ? 8 + 59 : 0;
    const spinner = r.mark ? 8 + 4 + scaled(12, k) : 0;
    const fixed = word + spinner + more + pill + gaps;
    for (let w = Math.ceil(fixed); w <= 480; w += 4) {
      const natural = Math.ceil(r.title.length * 6.6 * k);
      const title = Math.min(Math.max(natural, resolve(h.titleFloorCss(r.title, leaves, k), w)), Math.max(resolve(h.titleMaxCss(r.title, h.titleRoom({ ...parts, line: r.line }, k), k, leaves), w), resolve(h.titleFloorCss(r.title, leaves, k), w)));
      const line = resolve(h.lineFloorCss(r.line, reserve(r.mark), k), w);
      const mark = r.mark ? resolve(h.markFloorCss(r.mark, scaled(12, k), reserve(null)), w) : 0;
      const drawn = title + word + line + mark + more + pill + gaps;
      assert.ok(drawn <= w + 0.5, `size ${base}, ${r.title}: a ${w} px middle draws ${Math.round(drawn)} px of floors, onto the time`);
    }
    // With room, nothing changes: the title keeps its whole floor.
    assert.equal(resolve(h.titleFloorCss(r.title, leaves, k), 2000), h.titleFloor(r.title, k));
  }
});

test("the row draws the title's floor and the \"+N\" through them, at the surface's ratio", async () => {
  const src = await readFile(join(import.meta.dirname, "..", "client/home-list.tsx"), "utf8");
  assert.match(src, /minWidth: Platform\.OS === "web" \? titleFloorCss\(titleText, titleLeaves\(\{[^}]*\}, scale\), scale\) as unknown as number : titleFloor\(titleText, scale\)/, "the title's floor gives way on the web");
  assert.match(src, /titleMaxCss\(titleText, titleRoom\(\{[^}]*\}, scale\), scale, titleLeaves\(\{[^}]*\}, scale\)\)/, "its max-width never holds it above the room either");
  assert.match(src, /morePx\(hidden\.size, ratio\)/, "\"+N\" keeps its width at the surface's Interface size");
  assert.doesNotMatch(src, /const morePx =/, "one morePx, in shared/home.ts");
  // At the default size every width is what it was.
  assert.equal(h.morePx(2), 6 + 8 * 2 + 2);
  assert.equal(h.morePx(12, 1), 6 + 8 * 3 + 2);
});

test("a chip's width follows the Interface size: the rail starts at it and a red chip holds it whole", async () => {
  // 2026-12-21, rowchips at Interface size 18, lists 400 and 360: a red PR chip held at its 11 px width (railHolds)
  // drew its words at 14 px and was clipped to a sliver by the rail's wrap.
  const red = { badges: [{ text: "Conflict", tone: "danger" as const }], pr: { label: "#142", tone: "open", checks: { text: "✗ 2", tone: "danger" }, url: null } } as never;
  for (const base of [18, 21]) {
    const k = base / 14;
    // Words at 11 px scale; padding, gaps and the 11 px icon don't: "Conflict" alone is 12 + 8 characters.
    assert.equal(h.railKeeps({ badges: [{ text: "Conflict", tone: "danger" }], pr: null } as never, k), Math.ceil(12 + 8 * 5.1 * k) + 8);
    assert.ok(h.railHolds(red, k) > h.railHolds(red), `size ${base}: the hold grows with its words`);
    assert.equal(h.railHolds(red, 1), h.railHolds(red), "unchanged at the default size");
  }
  const src = await readFile(join(import.meta.dirname, "..", "client/home-list.tsx"), "utf8");
  assert.match(src, /const holds = railHolds\(s, ratio\);/, "the rail holds its red chips at the surface's size");
  assert.match(src, /flexBasis: railKeeps\(s, ratio\)/, "and starts at its first chip's width at that size");
  assert.doesNotMatch(src, /railHolds\(rail\)|railKeeps\(s\)/, "every reserve reads the hold at the row's ratio");
});
