import { test } from "node:test";
import assert from "node:assert/strict";
import { buildInbox, type InboxPr, type Section, type SortKey } from "../shared/pr-inbox";
import { stackElsewhere } from "../shared/pr-stacks";
import { VIEW_CHOICES, mergeViewChoices, viewChoice, viewChoicesSchema } from "../shared/view-choices";
import { H, NOW, pr } from "./support/inbox-pr";

// Invariant 1101 (prs-stacks-in-sections). Invented data only: people, repositories, numbers and titles are made up.
const ME = ["kai-dev"];
const asked = [{ login: "dana-l", state: "waiting" as const }];

/**
 * Waiting on others holds: a stack of three (4101 base, 4103 head) whose base waits longest and whose head's title
 * sorts first, two lone PRs (4200 newest, 4307 the largest) and a stack of two in acme/api (51, 52).
 */
function fixture(): InboxPr[] {
  return [
    pr({ number: 4101, title: "Seed the ledger tables", headRef: "s1", reviewers: asked, updatedAt: NOW - 30 * H, additions: 20, deletions: 0 }),
    pr({ number: 4102, title: "Post ledger entries", baseRef: "s1", headRef: "s2", reviewers: asked, updatedAt: NOW - 6 * H, additions: 40, deletions: 0 }),
    pr({ number: 4103, title: "Audit the ledger nightly", baseRef: "s2", headRef: "s3", reviewers: asked, updatedAt: NOW - 5 * H, additions: 30, deletions: 0 }),
    pr({ number: 4200, title: "Rename the export flag", reviewers: asked, updatedAt: NOW - 1 * H, additions: 5, deletions: 1 }),
    pr({ number: 4307, title: "Move tax rules to config", reviewers: asked, updatedAt: NOW - 11 * H, additions: 1111, deletions: 91 }),
    pr({ repo: "acme/api", number: 51, title: "Zone the rate limits", headRef: "x1", reviewers: asked, updatedAt: NOW - 8 * H, additions: 60, deletions: 0 }),
    pr({ repo: "acme/api", number: 52, title: "Paginate the keys list", baseRef: "x1", headRef: "x2", reviewers: asked, updatedAt: NOW - 2 * H, additions: 700, deletions: 0 }),
  ];
}

const sorted = (sort: SortKey, prs = fixture()) => buildInbox({ prs, logins: ME, now: NOW, sections: { custom: [], prefs: { waiting: { sort } } } });
const waitingOf = (sections: Section[]) => sections.find(s => s.id === "waiting")!;
const nums = (s: Section) => s.rows.map(r => r.pr.number);

test("prs-stacks-in-sections: a stack's rows sit together in its section under every sort", () => {
  for (const sort of ["updated", "waiting", "title", "changes"] as const) {
    const inbox = sorted(sort);
    const rows = waitingOf(inbox.sections).rows;
    for (const id of new Set(rows.flatMap(r => r.stack ? [r.stack.id] : []))) {
      const at = rows.flatMap((r, i) => r.stack?.id === id ? [i] : []);
      assert.equal(at[at.length - 1]! - at[0]!, at.length - 1, `${sort}: stack ${id} is one block`);
    }
  }
});

test("prs-stacks-in-sections: a block sits where its best PR sorts, its rows head first", () => {
  // Waiting longest: the base #4101 waits longest (30 h), so its whole stack leads, head first.
  assert.deepEqual(nums(waitingOf(sorted("waiting").sections)), [4103, 4102, 4101, 4307, 52, 51, 4200]);
  // Updated: #4200 is the newest; the acme/api stack's #52 (2 h) is next, then the ledger stack by #4103 (5 h).
  assert.deepEqual(nums(waitingOf(sorted("updated").sections)), [4200, 52, 51, 4103, 4102, 4101, 4307]);
  // Title: "Audit the ledger nightly" (#4103) is first, so the ledger stack leads; "Paginate the keys list" (#52) places acme/api.
  assert.deepEqual(nums(waitingOf(sorted("title").sections)), [4103, 4102, 4101, 4307, 52, 51, 4200]);
  // Changes: #4307 (1202 lines) leads; #52 (700) places acme/api before the ledger stack's largest (#4102, 40).
  assert.deepEqual(nums(waitingOf(sorted("changes").sections)), [4307, 52, 51, 4103, 4102, 4101, 4200]);
});

test("prs-stacks-in-sections: there is no switch; a saved prs_group is ignored without an error", () => {
  assert.ok(!("prs_group" in VIEW_CHOICES), "no Group by stack choice");
  assert.equal(viewChoice({ view_choices: { prs_group: "stack", prs_view: "stats" } }, "prs_view"), "stats", "the other choices still read");
  assert.deepEqual(mergeViewChoices({ prs_group: "stack", prs_view: "list" }, {}), { prs_view: "list" }, "the old value drops out quietly");
  assert.ok(viewChoicesSchema.safeParse({ prs_group: "stack" }).success, "an old Display document still reads");
});

test("prs-stacks-in-sections: a section holds the same PRs and count under every sort (blocks never move a PR between sections)", () => {
  const base = sorted("updated").sections;
  for (const sort of ["waiting", "title", "changes"] as const) {
    const on = sorted(sort).sections;
    assert.deepEqual(on.map(s => s.id), base.map(s => s.id), "the same sections, in the same order");
    on.forEach((s, i) => {
      const other = base[i]!;
      assert.equal(s.count, other.count, `${s.id} counts the same`);
      assert.deepEqual([...s.rows.map(r => r.key)].sort(), [...other.rows.map(r => r.key)].sort(), `${s.id} holds the same PRs`);
      assert.ok(!s.id.startsWith("stack:"), "no stack cards");
    });
  }
});

test("prs-stacks-in-sections: ties keep a stable order", () => {
  const same = fixture().map(p => ({ ...p, title: "Same title", additions: 10, deletions: 0, updatedAt: NOW - 4 * H }));
  for (const sort of ["updated", "waiting", "title", "changes"] as const) {
    const a = nums(waitingOf(sorted(sort, same).sections));
    const b = nums(waitingOf(sorted(sort, [...same].reverse()).sections));
    assert.deepEqual(a, b, `${sort}: the input's order never decides a tie`);
    assert.deepEqual(a, nums(waitingOf(sorted(sort, same).sections)), `${sort}: the same read draws the same order`);
  }
});

test("prs-stacks-in-sections: a stack split across sections says where its other PRs are", () => {
  // #4102 came back with changes: it sits in Returned to you, its stack's base and head stay in Waiting on others.
  const prs = fixture().map(p => p.number === 4102 ? { ...p, decision: "changes" as const, reviewers: [{ login: "dana-l", state: "changes" as const }] } : p);
  const inbox = sorted("waiting", prs);
  const on = inbox.sections;
  assert.deepEqual(nums(waitingOf(on)).slice(0, 2), [4103, 4101], "the members here stay together");
  assert.ok(on.find(s => s.id === "returned")!.rows.some(r => r.pr.number === 4102));
  const id = inbox.rows.get("example/app#4101")!.stack!.id;
  assert.deepEqual(stackElsewhere(on, "waiting", id).map(x => [x.section, x.refs]), [["returned", ["#4102"]]]);
  assert.deepEqual(stackElsewhere(on, "returned", id).map(x => [x.section, x.refs]), [["waiting", ["#4103", "#4101"]]]);
  assert.deepEqual(stackElsewhere(on, "waiting", inbox.rows.get("acme/api#51")!.stack!.id), [], "a whole stack has nothing elsewhere");
});
