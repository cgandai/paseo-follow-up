import { testStore, tempDir } from "./support/store-temp-dir";
import test from "node:test";
import assert from "node:assert/strict";
import { Inbox, type AgentInfo, type Directory } from "../server/inbox";
import { pr, snapshot, workspace } from "./fixtures";

/**
 * stop-following-ends-follow-ups-flags (2026-12-21 audit, the harness): after Stop following, the workspace's row stayed
 * on Home as "Review · Merge conflict to fix on #160". Follow-up withdraws its own PR flags (a conflict, red checks,
 * threads to fix) when their fact ends, but read those facts only from tracked workspaces: an agent whose workspace was
 * no longer followed kept its last flag for good.
 */
const T0 = "2026-12-21T09:00:00.000Z";
const at = (min: number) => new Date(Date.parse(T0) + min * 60_000).toISOString();
const agentInfo = (id: string): AgentInfo => ({ id, workspaceId: "w1", parentAgentId: null, title: id, status: "idle", archivedAt: null, updatedAt: null, lastUserMessageAt: null, requiresAttention: false, attentionReason: null });
const directory: Directory = { agent: async (id: string) => agentInfo(id), tail: async () => [] } as unknown as Directory;
const none = { prompt: async () => null, lastUserMessageAt: async () => null } as never;
const conflicted = pr({ key: "example/app#160", number: 160, snapshot: snapshot({ conflict: true, head: "h1" }) } as never);
const red = pr({ key: "example/app#161", number: 161, snapshot: snapshot({ failedChecks: ["lint"], head: "h2" }) } as never);
const follow = (tracking: boolean, prs: unknown[] = [conflicted]) => ({ version: 1 as const, workspaces: [workspace({ id: "w1", mainAgentId: "a1", enable_tracking: tracking, prs: prs as never })] });

async function inbox(t: { after(fn: () => unknown): void }) {
  const dir = await tempDir(t, "follow-stop-following-");
  const box = testStore(Inbox, dir, { enabled: async () => ({ enable_inbox: true, enable_inbox_pr_closed: true }), directory, sources: none, guard: async () => null, now: () => Date.parse(at(1)) });
  await box.store.mutate(s => { s.importedAt = at(0); s.primedAt = at(0); s.notifiedAt = at(0); });
  return box;
}
const reasons = async (box: Inbox) => (await box.store.snapshot()).entries.a1?.needs?.reasons.map(r => `${r.reason}: ${r.detail}`) ?? [];

test("stop-following-ends-follow-ups-flags: Stop following withdraws Follow-up's own PR flag on the workspace's agent", async t => {
  const box = await inbox(t);
  await box.observeFollowUp(follow(true) as never);
  assert.deepEqual(await reasons(box), ["review: Merge conflict to fix on #160"], "a followed workspace's conflict flags its agent");
  await box.observeFollowUp(follow(false) as never);
  assert.deepEqual(await reasons(box), [], "once it isn't followed, Follow-up's flag goes with it");
  // Following again flags again (the fact still holds), once: the withdrawal forgot that it had notified it.
  await box.observeFollowUp(follow(true) as never);
  assert.deepEqual(await reasons(box), ["review: Merge conflict to fix on #160"], "following again brings the still-current flag back");
  await box.observeFollowUp(follow(true) as never);
  assert.deepEqual(await reasons(box), ["review: Merge conflict to fix on #160"], "and the next pass doesn't add it twice");
});

test("stop-following-ends-follow-ups-flags: red checks come back once on following again", async t => {
  const box = await inbox(t);
  await box.observeFollowUp(follow(true, [red]) as never);
  assert.deepEqual(await reasons(box), ["ci: #161 lint"]);
  await box.observeFollowUp(follow(false, [red]) as never);
  assert.deepEqual(await reasons(box), []);
  await box.observeFollowUp(follow(true, [red]) as never);
  await box.observeFollowUp(follow(true, [red]) as never);
  assert.deepEqual(await reasons(box), ["ci: #161 lint"], "the unchanged red head flags again, once");
});

test("stop-following-ends-follow-ups-flags: a flag the developer dismissed doesn't come back on following again", async t => {
  const box = await inbox(t);
  await box.observeFollowUp(follow(true) as never);
  await box.store.mutate(s => { s.entries.a1!.needs = null; });
  await box.observeFollowUp(follow(false) as never);
  await box.observeFollowUp(follow(true) as never);
  assert.deepEqual(await reasons(box), [], "only a flag the unfollow withdrew is forgotten");
});

test("stop-following-ends-follow-ups-flags: an agent's own ask stays", async t => {
  const box = await inbox(t);
  await box.observeFollowUp(follow(true) as never);
  await box.store.mutate(s => { const e = s.entries.a1!; e.needs = { since: at(1), reasons: [...e.needs!.reasons, { reason: "permission", at: at(1), detail: "Run the migration", dedupeKey: "perm" }] }; });
  await box.observeFollowUp(follow(false) as never);
  assert.deepEqual(await reasons(box), ["permission: Run the migration"], "only Follow-up's facts leave");
});
