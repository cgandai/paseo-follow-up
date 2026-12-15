// The invariants live one per file in invariants/ (AGENTS.md, "Invariants"; scripts/invariants.mjs) so that two PRs
// adding or changing different invariants never touch the same lines. 2026-12-15: 18 of the day's 31 merged PRs
// touched AGENTS.md's one numbered list and kept re-conflicting each other.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FILE_NAME, parseItems, problems, readInvariants, renderIndex, rescued, slugOf, writeItems } from "../scripts/invariants.mjs";

test("invariants: every file is <number>-<slug>.md, opens with its own number, and no number is used twice", () => {
  const items = readInvariants();
  assert.ok(items.length > 400, "found the invariants");
  assert.deepEqual(problems(items), []);
});

test("invariants: a file's slug is the one its text names", () => {
  const off = readInvariants().filter(i => /^\d+\. \*\*.+?\*\*\s*\(`[a-z0-9-]+`/.test(i.body) && slugOf(i.body) !== i.slug);
  assert.deepEqual(off.map(i => `${i.file} names ${slugOf(i.body)}`), []);
});

test("invariants: AGENTS.md holds no numbered invariant again", () => {
  const agents = readFileSync(new URL("../AGENTS.md", import.meta.url), "utf8");
  assert.deepEqual(parseItems(agents).filter(i => /^\d+\. \*\*/.test(i.body)).map(i => i.number), [], "put it in invariants/<number>-<slug>.md");
});

test("invariants: the index is in number order, one line each, and isn't committed", () => {
  const items = readInvariants();
  const numbers = [...renderIndex(items).matchAll(/^(\d+)\. \[/gm)].map(m => Number(m[1]));
  assert.equal(numbers.length, items.length);
  assert.deepEqual(numbers, [...numbers].sort((a, b) => a - b));
  // 99 sorts before 100 and 1000 after 999 by number, whatever the file names' width.
  const dir = mkdtempSync(join(tmpdir(), "invariants-"));
  try {
    for (const n of [1000, 99, 100]) writeFileSync(join(dir, `${n}-x${n}.md`), `${n}. **Rule ${n}.** Text.\n`);
    assert.deepEqual(readInvariants(dir).map(i => i.number), [99, 100, 1000]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.match(readFileSync(new URL("../.gitignore", import.meta.url), "utf8"), /^\/invariants\/INDEX\.md$/m);
});

test("invariants: problems() names a misnamed file, a wrong number and a duplicate", () => {
  const found = problems([
    { file: "Bad Name.md", number: NaN, slug: "", title: "", body: "1. **A.**\n" },
    { file: "501-a.md", number: 501, slug: "a", title: "A", body: "502. **A.**\n" },
    { file: "600-b.md", number: 600, slug: "b", title: "B", body: "600. **B.**\n" },
    { file: "600-c.md", number: 600, slug: "c", title: "C", body: "600. **C.**\n" },
  ]);
  assert.equal(found.length, 3);
  assert.match(found[0], /<number>-<slug>\.md/);
  assert.match(found[1], /says 502/);
  assert.match(found[2], /taken by 600-b\.md/);
  assert.ok(FILE_NAME.test("832-a-new-rule.md"));
});

test("invariants: --rescue moves only what a branch added or changed in the old list", () => {
  const base = "## Invariants\n\nIntro.\n\n1. **One.** (`one`) Text.\n2. **Two.** Text\n   more.\n\n## Bugs\n";
  const mine = "## Invariants\n\nIntro.\n\n1. **One.** (`one`) Text.\n2. **Two.** Text\n   changed.\n501. **New rule.** (`new-rule`) Text.\n\n## Bugs\n";
  const items = rescued(mine, base);
  assert.deepEqual(items.map(i => [i.number, i.slug]), [[2, "two"], [501, "new-rule"]]);
  const dir = mkdtempSync(join(tmpdir(), "invariants-"));
  try {
    writeFileSync(join(dir, "002-old-slug.md"), "2. **Two.** Text\n   more.\n");
    assert.deepEqual(writeItems(items, dir), ["002-two.md", "501-new-rule.md"]);
    assert.deepEqual(readInvariants(dir).map(i => i.file), ["002-two.md", "501-new-rule.md"], "the old file of a renamed one is gone");
    assert.equal(readFileSync(join(dir, "002-two.md"), "utf8"), "2. **Two.** Text\n   changed.\n");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
