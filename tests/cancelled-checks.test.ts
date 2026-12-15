import test from "node:test";
import assert from "node:assert/strict";
import { checkVerdict } from "../shared/latest-checks";
import { parsePr } from "../server/github";
import { factsOf, parsePrNode } from "../server/pr-inbox";
import { checksOf } from "../server/gitlab";
import { watchVerdict, type CheckWatch, type WatchedPr } from "../shared/check-watch";

// Invariant INVNUM (`a-cancelled-check-never-failed`): a cancelled run is not a failure. A PR opened with a label gets two
// workflow runs on one head; the newer one cancels the older (CI's `concurrency`), whose jobs all end CANCELLED,
// including a job only the older event runs. Before the newer run's jobs exist, every check reads CANCELLED, and the
// checks notice said "3 checks failed: build, smoke, nightly" while build and smoke were about to queue again.
// Every repository, check name and number here is invented.

const HEAD = "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c";
type Run = { name: string; status: string; conclusion: string | null; databaseId?: number; startedAt?: string | null };
const old = (name: string, id: number): Run => ({ name, status: "COMPLETED", conclusion: "CANCELLED", databaseId: id, startedAt: "2026-04-07T08:00:02Z" });
const fresh = (name: string, id: number): Run => ({ name, status: "QUEUED", conclusion: null, databaseId: id, startedAt: null });
const cancelledOnly = [old("build", 7201), old("smoke", 7202), old("nightly", 7203)];
const withNewer = [...cancelledOnly, fresh("build", 7290), fresh("smoke", 7291)];

function prNode(runs: Run[]) {
  return {
    number: 62, title: "Speed up the importer", url: "https://github.com/acme/app/pull/62", state: "OPEN", updatedAt: "2026-04-07T08:01:00Z",
    headRefOid: HEAD, headRefName: "importer", baseRefName: "main", isDraft: false, mergeable: "MERGEABLE", mergeStateStatus: "BLOCKED", reviewDecision: "",
    isInMergeQueue: false, autoMergeRequest: null, mergeCommit: null, mergedAt: null, author: { login: "alice" },
    reviewRequests: { pageInfo: { hasNextPage: false }, nodes: [] }, latestReviews: { pageInfo: { hasNextPage: false }, nodes: [] },
    reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] },
    repository: { nameWithOwner: "acme/app" },
    commits: { nodes: [{ commit: { oid: HEAD, committedDate: "2026-04-07T08:00:00Z", statusCheckRollup: { contexts: {
      totalCount: runs.length, pageInfo: { hasNextPage: false }, nodes: runs.map(r => ({ __typename: "CheckRun", ...r })),
    } } } }] },
  };
}
const snap = (runs: Run[]) => parsePr(prNode(runs), "main", "2026-04-07T08:01:00Z", ["build"]);

test("checkVerdict: one rule for every reader; cancelled, skipped and stale are never failed", () => {
  const run = (status: string, conclusion: string | null) => ({ __typename: "CheckRun", name: "x", status, conclusion });
  assert.equal(checkVerdict(run("COMPLETED", "FAILURE")), "failed");
  assert.equal(checkVerdict(run("COMPLETED", "TIMED_OUT")), "failed");
  assert.equal(checkVerdict(run("COMPLETED", "CANCELLED")), "cancelled");
  assert.equal(checkVerdict(run("COMPLETED", "STALE")), "cancelled");
  assert.equal(checkVerdict(run("COMPLETED", "SKIPPED")), "skipped");
  assert.equal(checkVerdict(run("COMPLETED", "NEUTRAL")), "skipped");
  assert.equal(checkVerdict(run("QUEUED", null)), "running");
  assert.equal(checkVerdict(run("COMPLETED", "SUCCESS")), "passed");
  assert.equal(checkVerdict({ __typename: "StatusContext", context: "ci/deploy", state: "PENDING" }), "running");
  assert.equal(checkVerdict({ __typename: "StatusContext", context: "ci/deploy", state: "ERROR" }), "failed");
});

test("parsePr: checks a newer run cancelled never read as failed, before or after the newer run queues", () => {
  for (const runs of [cancelledOnly, withNewer]) {
    const s = snap(runs);
    assert.deepEqual(s.failedChecks, []);
    assert.deepEqual(s.otherFailedChecks, []);
    assert.equal(s.checksPending, true, "a required check whose newest run was cancelled hasn't reported");
  }
  assert.equal(snap(cancelledOnly).checksSeen, 0, "a cancelled run is nothing reported on the head");
  assert.equal(snap(withNewer).checksRunning, true);
});

test("wait_for_checks never ends on cancelled runs", () => {
  const watch = { id: "w2", agentId: "agent-2", workspaceId: "ws-2", prKey: "acme/app#62", url: "", createdAt: "2026-04-07T08:00:00Z", until: "2026-04-07T09:00:00Z", answering: false, runningHead: null } as CheckWatch;
  const watched = (runs: Run[]): WatchedPr => ({ key: "acme/app#62", repo: "acme/app", number: 62, error: null, snapshot: snap(runs) });
  const now = Date.parse("2026-04-07T08:01:30Z");
  assert.equal(watchVerdict(watch, watched(cancelledOnly), now).fire, null, "every run cancelled, the newer one not listed yet");
  assert.equal(watchVerdict(watch, watched(withNewer), now).fire, null, "the newer run queued");
  const done = [...cancelledOnly, { ...fresh("build", 7290), status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-04-07T08:00:40Z" }, { ...fresh("smoke", 7291), status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-04-07T08:00:41Z" }];
  const fire = watchVerdict({ ...watch, runningHead: HEAD }, watched(done), now).fire;
  assert.equal(fire?.kind, "passed", "the older event's own cancelled job (nightly) never fails the newer run");
});

test("the Pull requests page: rows and facts never count a cancelled run as failed", () => {
  const row = parsePrNode(prNode(cancelledOnly), ["alice"], new Set())!;
  assert.equal(row.checks.failed, 0);
  assert.notEqual(row.checks.state, "failed");
  assert.deepEqual(row.checks.failedNames, []);
  assert.deepEqual(factsOf(prNode(cancelledOnly)).checks.map(c => c.state), ["skipped", "skipped", "skipped"]);
});

test("GitLab: a canceled job is not a failed one", () => {
  const out = checksOf({ sha: HEAD, head_pipeline: { id: 11, sha: HEAD, status: "canceled" } }, [{ id: 601, name: "build", status: "canceled", allow_failure: false }]);
  assert.deepEqual(out.failedChecks, []);
  assert.deepEqual(out.otherFailedChecks, []);
});
