import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as b from "../scripts/scale-budget.mjs";
import { clientBuildError } from "../scripts/client-size.mjs";
import { tempDir } from "./support/store-temp-dir";

/**
 * a-base-that-does-not-build-is-judged-by-the-cap (invariant 1068), the same-runner round's half. When the PR's base
 * doesn't build, its reads hold no readings, so no pair can be read and the head's own over-budget reading would stand
 * for a fix to that very base. The round reads the head alone and judges each leg by the median of those reads against
 * the same absolute budget. Numbers are invented.
 */
const head = (idleMb: number, roundPeakMb: number, inPhase = true) => ({ tree: "head" as const, idleMb, peakMb: roundPeakMb + 9, roundPeakMb, inPhase });

test("a broken base: a head whose median is under the budget passes, though one read is over", () => {
  const reads = [head(61, 40), head(74, 36), head(63, 43), head(59, 39)];
  const idle = b.headOnlyVerdict(reads, { leg: "idle", budgetMb: 70 });
  assert.deepEqual([idle.over, idle.medianMb, idle.reads], [false, 62, 4], JSON.stringify(idle));
  const peak = b.headOnlyVerdict(reads, { leg: "peak", budgetMb: 45 });
  assert.deepEqual([peak.over, peak.medianMb], [false, 39.5], "the peak judges each read's cold-start mean");
});

test("a broken base: a head whose median is over the budget fails", () => {
  const reads = [head(76, 40), head(79, 36), head(68, 43), head(81, 39)];
  const v = b.headOnlyVerdict(reads, { leg: "idle", budgetMb: 70 });
  assert.deepEqual([v.over, v.medianMb], [true, 77.5]);
});

test("a broken base: idle drops reads out of phase, and no reading never passes", () => {
  const v = b.headOnlyVerdict([head(95, 40, false), head(64, 40), head(66, 40)], { leg: "idle", budgetMb: 70 });
  assert.deepEqual([v.over, v.medianMb, v.reads], [false, 65, 2]);
  const none = b.headOnlyVerdict([head(64, 40, false)], { leg: "idle", budgetMb: 70 });
  assert.deepEqual([none.over, none.medianMb, none.reads], [true, null, 0]);
  assert.equal(b.headOnlyVerdict([], { leg: "peak", budgetMb: 45 }).over, true);
});

test("a broken base: a head read that failed fails its leg, though the median is within", () => {
  const reads = [head(61, 40), { ...head(62, 41), exit: 1 }, head(63, 43), head(59, 39)];
  const v = b.headOnlyVerdict(reads, { leg: "idle", budgetMb: 70 });
  assert.deepEqual([v.over, v.failedReads], [true, 1], JSON.stringify(v));
  assert.match(b.baseBrokenLine("x", [v]), /idle 61\.5 MB \(4 reads\), budget 70 MB, but 1 head read failed: over/);
  assert.equal(b.headOnlyVerdict(reads.map(r => ({ ...r, exit: 0 })), { leg: "idle", budgetMb: 70 }).over, false, "exit 0 reads count");
});

test("a broken base: one line says the base didn't build and what the head was judged on", () => {
  const reads = [head(61, 40), head(74, 36), head(63, 43), head(59, 39)];
  const verdicts = [b.headOnlyVerdict(reads, { leg: "idle", budgetMb: 70 }), b.headOnlyVerdict(reads, { leg: "peak", budgetMb: 45 })];
  const line = b.baseBrokenLine("Translator note: expected two plain string literals", verdicts);
  assert.equal(line.split("\n").length, 1);
  assert.match(line, /^The base does not build \(Translator note: expected two plain string literals\); judged this commit by the median of its own reads against the absolute budget: /);
  assert.match(line, /idle 62 MB \(4 reads\), budget 70 MB: within/);
  assert.match(line, /peak 39\.5 MB \(4 reads\), budget 45 MB: within/);
  assert.match(b.baseBrokenLine("x", [b.headOnlyVerdict([], { leg: "idle", budgetMb: 70 })]), /idle: no reading, budget 70 MB: over/);
});

test("clientBuildError: a base whose client build throws gives the build's first line; a buildable one gives null", async t => {
  const dir = await tempDir(t, "scale-paired-broken-");
  {
    mkdirSync(join(dir, "scripts"));
    writeFileSync(join(dir, "scripts", "build-client.mjs"), `export const CLIENT_EXTERNALS = [];\nexport async function buildClientEntry() { throw new Error("\\nTranslator note: expected two plain string literals\\n  at somewhere"); }\n`);
    assert.equal(await clientBuildError(dir), "Translator note: expected two plain string literals");
    // esbuild's own error starts with a header line; the line printed is the error under it (a second tree: imports cache).
    mkdirSync(join(dir, "esbuild", "scripts"), { recursive: true });
    writeFileSync(join(dir, "esbuild", "scripts", "build-client.mjs"), `export const CLIENT_EXTERNALS = [];\nexport async function buildClientEntry() { throw new Error("Build failed with 1 error:\\nshared/text/sample.ts:3:2: ERROR: expected two plain string literals"); }\n`);
    assert.equal(await clientBuildError(join(dir, "esbuild")), "shared/text/sample.ts:3:2: ERROR: expected two plain string literals");
  }
  assert.equal(await clientBuildError(process.cwd()), null);
});

test("scale-paired builds the base's client first and judges a broken base's head alone", () => {
  const src = readFileSync("scripts/scale-paired.mjs", "utf8");
  assert.match(src, /clientBuildError\(baseDir\)/);
  assert.match(src, /headOnlyVerdict\(/);
  assert.match(src, /baseBrokenLine\(/);
});
