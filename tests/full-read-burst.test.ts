import test from "node:test";
import assert from "node:assert/strict";
import { Github } from "../server/github";
import type { GithubApi } from "../server/github-api";
import { pr, snapshot } from "./fixtures";
import { checkedApi } from "./support/checked-graphql";

/**
 * Invariant 961 (`a-full-read-never-bursts`). 2026-12-16 live: opening one workspace that tracked hundreds of PRs (most of
 * them merged) sent a Refresh that read every one of them in full at once, close to half a counter in two minutes,
 * several times a day; one of GitHub's counters for the account ran out. Invented repository, numbers and costs only.
 */
const T0 = Date.parse("2026-03-02T10:00:00Z");
const LIMIT = 5000;
/** The test's own numbers: no full read spends more than 5 % of a counter in any 5 minutes. */
const WINDOW_MS = 5 * 60_000, CAP = LIMIT * 0.05;
const TICK = 15_000;

/** A fake GitHub: every PR read in full costs 2 points; each answer is kept with when it was spent. */
function fakeGithub(open: Set<number>, t: { now: number }) {
  const spent: { at: number; cost: number; numbers: number[] }[] = [];
  const api: GithubApi = checkedApi({
    async graphql(repo, query) {
      // A probe (one cheap query per account) answers nothing here, so a due PR is read in full: only full reads count.
      if (!query.includes("$owner")) return { data: { rateLimit: { cost: 1, remaining: 4000, resetAt: "2099-01-01T00:00:00Z", limit: LIMIT } } };
      const repository: Record<string, unknown> = { defaultBranchRef: { name: "main", branchProtectionRule: null, rules: { pageInfo: { hasNextPage: false }, nodes: [] } } };
      const numbers: number[] = [];
      for (const [, alias, n] of query.matchAll(/(p\d+):pullRequest\(number:(\d+)\)/g)) {
        const number = Number(n), merged = !open.has(number); numbers.push(number);
        repository[alias] = {
          number, title: "Tidy the export", url: `https://github.com/${repo}/pull/${number}`, state: merged ? "MERGED" : "OPEN", updatedAt: "2026-03-01T09:00:00Z",
          headRefOid: `head-${number}`, headRefName: `branch-${number}`, baseRefName: "main", isDraft: false, mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", reviewDecision: "APPROVED",
          isInMergeQueue: false, autoMergeRequest: null, mergeCommit: merged ? { oid: `merge-${number}` } : null, mergedAt: merged ? "2026-03-01T09:00:00Z" : null, author: { login: "alice" },
          reviewRequests: { pageInfo: { hasNextPage: false }, nodes: [] }, latestReviews: { pageInfo: { hasNextPage: false }, nodes: [] },
          baseRef: { branchProtectionRule: null, rules: { pageInfo: { hasNextPage: false }, nodes: [] }, associatedPullRequests: { nodes: [] } },
          reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] },
          commits: { nodes: [{ commit: { oid: `head-${number}`, statusCheckRollup: { contexts: { checkRunCountsByState: [{ state: "SUCCESS", count: 1 }], statusContextCountsByState: [], pageInfo: { hasNextPage: false }, nodes: [{ name: "verify", status: "COMPLETED", conclusion: "SUCCESS" }] } } } }] },
        };
      }
      const cost = numbers.length ? numbers.length * 2 : 1;
      if (numbers.length) spent.push({ at: t.now, cost, numbers });
      return { data: { rateLimit: { cost, remaining: 4000, resetAt: "2099-01-01T00:00:00Z", limit: LIMIT }, repository } };
    },
    async rest() { return []; },
  });
  return { api, spent };
}
/** The most any WINDOW_MS spent on full reads. */
const peak = (spent: { at: number; cost: number }[]) => Math.max(0, ...spent.map(s => spent.filter(x => x.at >= s.at && x.at < s.at + WINDOW_MS).reduce((a, x) => a + x.cost, 0)));

test("a-full-read-never-bursts: a Refresh of a workspace with hundreds of merged PRs is spread, open PRs first, and every PR is still read", async () => {
  const t = { now: T0 };
  const open = new Set([1, 2, 3, 4]);
  const prs = Array.from({ length: 300 }, (_, i) => {
    const number = i + 1, merged = !open.has(number);
    return pr({ key: `acme/app#${number}`, repo: "acme/app", number, snapshot: snapshot({ state: merged ? "MERGED" : "OPEN", url: `https://github.com/acme/app/pull/${number}` }) });
  });
  const { api, spent } = fakeGithub(open, t);
  const github = new Github(undefined, undefined, undefined, api, () => t.now);
  const fresh = new Set(prs.map(p => p.key));
  // Opening the workspace: everything is asked for fresh at once.
  const first = await github.observe(prs, { background: true, fresh });
  const firstCost = spent.reduce((a, s) => a + s.cost, 0);
  assert.ok(firstCost <= CAP, `the Refresh spent ${firstCost} points at once; a full read takes at most ${CAP} in ${WINDOW_MS / 60_000} minutes`);
  for (const n of open) assert.ok(spent.some(s => s.numbers.includes(n)), `open PR #${n} is read in the first pass`);
  for (const p of prs) assert.ok(first.has(p.key), "every PR answers, from its last read if it waits");
  assert.equal([...first.values()].filter(o => o.error).length, 0, "a PR that waits shows no error");
  // The rest follows on the timer's ticks, never past the cap, until every PR asked for was read.
  for (let i = 0; i < 4 * 60 && new Set(spent.flatMap(s => s.numbers)).size < prs.length; i++) {
    t.now += TICK;
    await github.observe(prs, { background: true });
  }
  assert.equal(new Set(spent.flatMap(s => s.numbers)).size, prs.length, "every PR the Refresh asked for is read in the end");
  assert.ok(peak(spent) <= CAP, `no ${WINDOW_MS / 60_000} minutes spend more than ${CAP} points (peak ${peak(spent)})`);
});
