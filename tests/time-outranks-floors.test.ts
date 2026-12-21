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

// The rows from the 2026-12-21 renders, one with a red PR chip, and one with every part (word, mark, Read).
const RED = { badges: [], pr: { label: "#142", tone: "open", checks: { text: "✗ 1", tone: "danger" }, url: null } } as never;
const ROWS = [
  { title: "Search filters", word: "Permission", line: "Accept or deny: Run the staging migration", mark: "1 running", hidden: 2, read: false, red: false },
  { title: "Push settings", word: null, line: "Decision · Default for new accounts", mark: null, hidden: 1, read: false, red: false },
  { title: "Billing retries", word: "Decision", line: "Retry card_declined twice", mark: null, hidden: 1, read: false, red: true },
  { title: "acme-order-export-to-the-warehouse", word: "Merged", line: "Order export runs nightly at 01:00", mark: "2 running", hidden: 3, read: true, red: false },
];

for (const base of [14, 18, 21]) test(`at Interface size ${base} a row's floors give way in order and fit beside the time`, () => {
  const k = base / 14;
  for (const r of ROWS) {
    const holds = r.red ? h.railHolds(RED, k) : 0;
    const parts = { word: r.word, mark: r.mark, rail: true, sendNow: false, read: r.read, holds };
    const reserve = (mark: string | null) => h.rowReserve({ title: r.title, ...parts, mark }, k);
    const readable = h.titleReadable(r.title, k), whole = h.wordPx(r.word, k), least = h.wordMinPx(r.word, k);
    // "+N" keeps the width it draws (6.4 px a character at 11 px, generous).
    const more = h.morePx(r.hidden, k);
    const drawnMore = 6 + Math.ceil((1 + String(r.hidden).length) * 6.4 * scaled(11, k) / 11);
    assert.ok(more >= drawnMore, `size ${base}: "+${r.hidden}" keeps ${more} px for the ${drawnMore} it draws`);
    // What never gives way, as drawn: the row's 10 px gaps (the line takes back the one after a word, -10; the mark
    // sits 6 px in), the mark's spinner, "+N", the Read pill.
    const gaps = 10 * (1 + (r.mark ? 1 : 0) + 1 + (r.read ? 1 : 0)) - (r.mark ? 6 : 0);
    const pill = r.read ? 8 + 59 : 0;
    const spinner = r.mark ? 8 + 4 + scaled(12, k) : 0;
    for (let w = Math.ceil(spinner + more + pill + gaps + least); w <= 480; w += 2) {
      const natural = Math.ceil(r.title.length * 6.6 * k);
      const floor = resolve(h.titleFloorCss(r.title, parts, k), w);
      const title = Math.min(Math.max(natural, floor), Math.max(resolve(h.titleMaxCss(r.title, h.titleRoom({ ...parts, line: r.line }, k), k, parts), w), floor));
      const word = r.word ? Math.min(whole, resolve(h.wordMaxCss(r.word, r.title, parts, k), w)) : 0;
      const held = holds ? resolve(h.holdsCss(holds, h.holdReserve(r.title, parts, k)), w) : 0;
      const folded = holds > 0 && held < holds - 0.5;
      const line = resolve(h.lineFloorCss(r.line, reserve(r.mark), k), w);
      const mark = r.mark ? resolve(h.markFloorCss(r.mark, scaled(12, k), reserve(null)), w) : 0;
      const drawn = title + word + line + (mark ? mark - spinner : 0) + spinner + (holds && !folded ? holds + 6 : 0) + more + pill + gaps;
      const at = `size ${base}, ${r.title}, a ${w} px middle`;
      assert.ok(drawn <= w + 0.5, `${at}: ${Math.round(drawn)} px of floors, onto the time`);
      // The order (2026-12-21, the orchestrator on "S…" beside a whole "Permission"): the title keeps its readable
      // floor until the kind word is at its least and the red chips have folded; a red chip folds only once the title
      // is down to its readable floor and the word to its least; the word gives way only once the title is readable-short.
      if (title < Math.min(readable, natural) - 0.5) assert.ok(word <= least + 0.5 && (!holds || folded), `${at}: the title (${title}) went below ${readable} first`);
      if (folded) assert.ok(title <= readable + 0.5 && word <= least + 0.5, `${at}: a red chip folded beside title ${title}, word ${word}`);
      if (r.word && word < whole - 0.5) assert.ok(title <= readable + 0.5, `${at}: the word gave way (${word}) beside title ${title}`);
    }
    // With room, nothing changes: the title keeps its whole floor, the word is whole, the red chips whole.
    assert.equal(resolve(h.titleFloorCss(r.title, parts, k), 2000), h.titleFloor(r.title, k));
    if (r.word) assert.ok(resolve(h.wordMaxCss(r.word, r.title, parts, k), 2000) >= whole, "with room the word is uncapped: its text sets its width");
  }
  // "Search…" drawn at 13 px: S 8 + e 6.67 + a 6.67 + r 4 + c 6 + h 6.67 + … 12 = 50 at 12 px.
  assert.equal(h.titleReadable("Search filters", k), Math.ceil(50 * h.textPx(13, k) / 12), "\"Search\" and the ellipsis");
  // A long first word keeps 8 characters: "acme-ord" = 6.67 + 6 + 10 + 6.67 + 4 + 6.67 + 4 + 6.67 = 50.68, + 12.
  assert.equal(h.titleReadable("acme-order-export-to-the-warehouse", k), Math.ceil(62.68 * h.textPx(13, k) / 12), "a long first word: 8 characters");
});

test("the row draws the title's floor and the \"+N\" through them, at the surface's ratio", async () => {
  const src = await readFile(join(import.meta.dirname, "..", "client/home-list.tsx"), "utf8");
  assert.match(src, /minWidth: Platform\.OS === "web" \? titleFloorCss\(titleText, parts, scale\) as unknown as number : titleFloor\(titleText, scale\)/, "the title's floor gives way on the web");
  assert.match(src, /const parts: RowParts = \{ word: [^}]*holds: railHolds\(rail, scale\) \};/, "one set of parts, the red chips' hold in it");
  assert.match(src, /maxWidth: Platform\.OS === "web" \? wordMaxCss\(s\.word, titleText, parts, scale\)/, "the kind word gives way with an ellipsis");
  assert.match(src, /<ChipRail s=\{rail\} c=\{c\} dim=\{older\} words=\{[^{}]*\} reserve=\{holdReserve\(titleText, parts, scale\)\} \/>/, "the red chips give way to the readable title and the least word only");
  assert.match(src, /titleMaxCss\(titleText, titleRoom\(\{[^}]*\}, scale\), scale, parts\)/, "its max-width never holds it above the room either");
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

test("a kind word is counted at the width it draws: never narrower (it would be cut beside a line with words), barely wider (the title would pay)", () => {
  // Measured at 12 px, the widest of system-ui, Inter, Arial and the Linux sans (2026-12-21). A flat 6 px a character
  // cut "Review" (39.3) at 36 and "Send" (28) at 24 while their lines still showed words; 7 cost "Search filters" 10 px.
  const drawn: Record<string, number> = { Permission: 59.3, Decision: 46, Review: 39.3, Send: 28, Question: 48, Conflict: 40, Approval: 47.4, Blocked: 42.7, Waiting: 39.6, Error: 26.7, Failed: 32.7, Merged: 40.7, Checking: 50, Plan: 24 };
  for (const [word, px] of Object.entries(drawn)) {
    assert.ok(h.wordPx(word) >= px, `${word}: counted ${h.wordPx(word)} for the ${px} it draws`);
    assert.ok(h.wordPx(word) <= px + 5, `${word}: counted ${h.wordPx(word)}, over the ${px} it draws by more than 5`);
  }
});
