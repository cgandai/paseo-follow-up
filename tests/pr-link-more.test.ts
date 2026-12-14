// Part two of invariants 461/462: the rest of Follow-up meets the Pull requests tab. A PR link in an agent's card (its
// text and its ref chips) and a linked item that is a PR preview and open it like every other PR link; the workspace's
// PR sheet offers the PR's page in Pull requests (feature on).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (f: string) => readFileSync(f, "utf8");

test("a card's inline PR link goes through the wrapper (through the seam: card-blocks sits under the PR detail)", () => {
  const s = src("client/card-blocks.tsx");
  assert.match(s, /prLinkOf\(r\.url\) \? prLinkText\(\)/);
  assert.match(s, /function Ref[\s\S]{0,900}usePrLinkSeam\(url, node,/);
});

test("a linked item that is a PR previews and opens it", () => {
  assert.match(src("client/linked.tsx"), /function LinkedRow[\s\S]{0,1600}usePrLinkSeam\(url, rowRef,/);
});

test("the workspace PR sheet offers the PR's page in Pull requests while the feature is on", () => {
  const s = src("client/pr-sheet.tsx");
  assert.match(s, /useFeatureOn\("prs"\)/);
  assert.match(s, /title="Open in Pull requests"[\s\S]{0,300}openPrPage\(/);
});
