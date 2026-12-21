import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyReviewerConfig, reviewerConfig, setReviewerConfig } from "../shared/reviewers";
import { tempDir, trackPersistence } from "./support/store-temp-dir";
import { checkedApi } from "./support/checked-graphql";
import { PrInbox, OPEN_MS, type PrInboxDeps } from "../server/pr-inbox";
import { outcomeWord, isUndoAction } from "../shared/pr-inbox";
import { BATCH_ACTIONS } from "../shared/pr-inbox";
import { NOW } from "./support/inbox-pr";
import { until } from "./support/until";

/**
 * a-click-draws-in-its-frame, the Pull requests page (2026-12-21 click-timing audit, task ead72c6f): a batch waited on a
 * fresh GitHub search before it queued (select 2 → Auto-merge: 730 ms at 300 ms RTT), and a row's final words came
 * only from the page's 1.5 s poll (Auto-merge: 1.6 s). Undo's runs had no pending words at all.
 */
const node = (n: number) => ({
  number: n, title: `Cache the price list ${n}`, url: `https://github.com/example/app/pull/${n}`, state: "OPEN", isDraft: false,
  updatedAt: "2026-03-10T09:00:00Z", additions: 8, deletions: 1, changedFiles: 2, baseRefName: "main", headRefName: `feat/cache-${n}`, headRefOid: `def${n}`,
  author: { login: "kai-dev", name: "Kai Doe" }, repository: { nameWithOwner: "example/app", viewerPermission: "WRITE" },
  reviewDecision: "REVIEW_REQUIRED", mergeStateStatus: "BLOCKED", mergeable: "MERGEABLE", isInMergeQueue: false, autoMergeRequest: null,
  commits: { nodes: [] }, reviewRequests: { nodes: [] }, latestReviews: { nodes: [] }, reviewThreads: { totalCount: 0, nodes: [] }, labels: { nodes: [] },
});
const NUMBERS = [5120, 5121];
const KEYS = NUMBERS.map(n => `example/app#${n}`);
const answer = () => ({ data: { viewer: { login: "kai-dev" }, rateLimit: { remaining: 4990, limit: 5000, cost: 1, resetAt: "2026-03-10T13:00:00Z" }, open: { nodes: NUMBERS.map(node) }, merged: { nodes: [] }, requested: { nodes: [] } } });

function harness(dir: string) {
  let now = NOW; let searchHangs = false; let searches = 0;
  let openWrites!: () => void; const writes = new Promise<void>(r => { openWrites = r; });
  const deps: PrInboxDeps = {
    dir, now: () => now, on: () => true, workspaceOf: async () => null,
    repoApi: checkedApi({ graphql: async () => { throw new Error("no GitHub read expected"); } }),
    api: checkedApi({ accounts: async () => ["kai-dev"], graphqlAs: async () => { searches++; if (searchHangs) await new Promise(() => undefined); return answer(); } }),
    act: async () => { await writes; return { state: "submitted", result: "", asked: ["rin-q"] }; },
  };
  return { deps, openWrites, age: () => { now += OPEN_MS + 1; }, hang: () => { searchHangs = true; }, searches: () => searches };
}

test("a-click-draws-in-its-frame: a page batch queues against the saved copy, never behind a fresh search", async t => {
  const dir = await tempDir(t, "pr-batch-saved-");
  const before = reviewerConfig(); t.after(() => setReviewerConfig(before));
  setReviewerConfig({ ...emptyReviewerConfig(), repos: { "example/app": [{ login: "rin-q", name: null }] } });
  const h = harness(dir);
  const inbox = trackPersistence(dir, new PrInbox(h.deps));
  await inbox.read({ wait: true });
  // The copy is now due for a search, and GitHub's search never answers.
  h.age(); h.hang();
  const got: { reply?: Awaited<ReturnType<PrInbox["batch"]>> } = {};
  void inbox.batch("add_reviewers", KEYS, undefined, { ack: true }).then(r => { got.reply = r; });
  await until(() => !!got.reply, "the reply while GitHub's search hangs");
  assert.deepEqual(got.reply!.results.map(r => r.state), ["running", "running"]);
  assert.equal(h.searches(), 2, "the due search still starts behind it");
  h.openWrites();
  await inbox.close();
});

test("a-click-draws-in-its-frame: the page's settle read answers once the queued batch ran, with its final outcomes", async t => {
  const dir = await tempDir(t, "pr-batch-saved-");
  const before = reviewerConfig(); t.after(() => setReviewerConfig(before));
  setReviewerConfig({ ...emptyReviewerConfig(), repos: { "example/app": [{ login: "rin-q", name: null }] } });
  const h = harness(dir);
  const inbox = trackPersistence(dir, new PrInbox(h.deps));
  await inbox.read({ wait: true });
  await inbox.batch("add_reviewers", KEYS, undefined, { ack: true });
  let settled: Awaited<ReturnType<PrInbox["read"]>> | null = null;
  void inbox.read({ settle: true }).then(v => { settled = v; });
  for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
  assert.equal(settled, null, "it waits while the writes run");
  h.openWrites();
  await until(() => !!settled, "the settle read after the writes");
  for (const k of KEYS) assert.equal(settled!.outcomes[k]?.state, "submitted", "it carries the final outcome, no poll needed");
  await inbox.close();
});

test("a-click-draws-in-its-frame: a search the batch started behind its saved copy lands stale when a write ran meanwhile (fu-378)", async t => {
  const dir = await tempDir(t, "pr-batch-saved-");
  const before = reviewerConfig(); t.after(() => setReviewerConfig(before));
  setReviewerConfig({ ...emptyReviewerConfig(), repos: { "example/app": [{ login: "rin-q", name: null }] } });
  let release!: () => void; let held = false; let searches = 0;
  const gate = new Promise<void>(r => { release = r; });
  let now = NOW;
  const deps: PrInboxDeps = {
    dir, now: () => now, on: () => true, workspaceOf: async () => null,
    repoApi: checkedApi({ graphql: async () => { throw new Error("no GitHub read expected"); } }),
    api: checkedApi({ accounts: async () => ["kai-dev"], graphqlAs: async () => { searches++; if (held) await gate; return answer(); } }),
    act: async () => ({ state: "submitted", result: "", asked: ["rin-q"] }),
  };
  const inbox = trackPersistence(dir, new PrInbox(deps));
  await inbox.read({ wait: true });
  now += OPEN_MS + 1; held = true;
  // The batch acts on the saved copy; the due search starts behind it and lands only after the write.
  await inbox.batch("add_reviewers", KEYS);
  assert.equal(searches, 2, "the due search started behind the batch");
  release();
  await until(() => !inbox.last()?.reading, "the held search landed");
  held = false;
  const after = await inbox.read({});
  assert.equal(after.reading, true, "the pre-write search never passes for fresh: the page reads again");
  await inbox.close();
});

test("a-click-draws-in-its-frame: every action a page batch runs, Undo's included, reads as pending and done on its row", () => {
  for (const action of BATCH_ACTIONS) {
    const running = outcomeWord({ action, phase: "running" });
    const done = outcomeWord({ action, phase: "done" });
    assert.ok(running.text && running.running, `${action}: a pending word`);
    assert.ok(done.text, `${action}: a done word`);
  }
  assert.ok(isUndoAction("remove_reviewers") && !isUndoAction("add_reviewers"));
});
