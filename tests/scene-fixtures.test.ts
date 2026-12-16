// What a kept scene waits for is what its fixture produces (invariant scene-fixtures-match-the-app). 2026-12-16: three
// kept scenes had rotted unseen, because nothing ran them. prs-gitlab and restart passed on their own and failed only
// beside brief-design, whose seed-narrowing trait dropped their workspaces; brief-design waited for its stored headline
// exactly, though the page has drawn it with "· N need you" since #884. These checks run without a daemon or a browser.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NARROWS_SEED, seedConflict } from "../scripts/shots/index.mjs";
import { drawnHeadline } from "../scripts/shots/brief-design.mjs";
import { withNeeds } from "../shared/daily-message.ts";

test("scene fixtures: every trait that empties the shared seed is in NARROWS_SEED", () => {
  const text = readFileSync("scripts/screenshots.mjs", "utf8");
  const narrowing = [...text.matchAll(/if \(wants\("([a-z0-9-]+)"\)\) specs\.splice\(0, specs\.length\b/g)].map(m => m[1]);
  assert.ok(narrowing.length >= 1, "found the seed's narrowing traits");
  assert.deepEqual([...new Set(narrowing)].sort(), [...NARROWS_SEED].sort(), "a trait that empties the seed must be in NARROWS_SEED (scripts/shots/index.mjs)");
  assert.match(text, /seedConflict\(only, /, "scripts/screenshots.mjs refuses a run that shares a narrowed seed");
});

test("scene fixtures: a seed-narrowing scene runs on its own", () => {
  const traits: Record<string, string[]> = { "brief-design": ["overseer-provider", "seed-audit-billing-email"], "prs-gitlab": ["prs-api"], restart: [] };
  const of = (n: string) => traits[n] ?? [];
  assert.equal(seedConflict(["brief-design"], of), null);
  assert.equal(seedConflict(["prs-gitlab", "restart"], of), null);
  assert.match(seedConflict(["activity", "brief-design", "prs-gitlab", "restart"], of) ?? "", /^brief-design narrows the shared seed .* not with activity, prs-gitlab, restart$/);
});

test("scene fixtures: brief-design waits for today's headline as the page draws it", () => {
  const stored = "2 asks from Slack, ACME-431 raised to Urgent";
  for (const needs of [0, 1, 2, 12]) assert.match(withNeeds(stored, needs), drawnHeadline(stored), `with ${needs} waiting`);
  // Still exact: another headline, or the Assistant row's dated line, is not today's headline.
  assert.doesNotMatch("Nothing new since yesterday", drawnHeadline(stored));
  assert.doesNotMatch(`Wed, Mar 4 · ${stored}`, drawnHeadline(stored));
  assert.match(withNeeds("A (b) [c] + d?", 3), drawnHeadline("A (b) [c] + d?"), "regex characters in a headline");
});
