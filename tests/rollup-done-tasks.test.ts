import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { coordinatorsDone } from "../shared/coordination";
import { turnEndDecision } from "../shared/turn-checks.mjs";
import { NOT_A_STOP } from "../shared/landed-closes";
import { scopes } from "../server/scopes";
import { CheckWatches } from "../server/check-watches";
import { tempDir, trackPersistence } from "./support/store-temp-dir";
import type { Obligation, Workspace } from "../shared/model";
import { clock, workspace } from "./fixtures";

/**
 * 876.2 (F8): the main agent's turn-end roll-up also counts the tasks its coordinators (any agent it handed a task to)
 * finished since it last heard, including the ones Follow-up closed because their PRs landed. A dry-run close changes
 * no task, so it never counts. Each finished task is counted once; off with One list of tasks nothing moves.
 */
const iso = (ms: number) => new Date(ms).toISOString();
const hour = 3_600_000;
const task = (id: string, patch: Partial<Obligation> = {}): Obligation => ({ id, title: `Task ${id}`, status: "done", afterPrs: [], evidence: "Shipped", enable_follow_up: false, revision: 1, workingAgentId: "area-agent", updatedAt: iso(clock - hour), finishedAt: iso(clock - hour), ...patch });
const lead = (obligations: Obligation[], patch: Partial<Workspace> = {}) => workspace({ id: "lead", mainAgentId: "lead-agent", obligations, prs: [], ...patch });
const base = { trigger: "hook" as const, role: "main" as const, root: true, nudgeOn: false, changed: false, synced: false, needsYouCalled: false, askedElsewhere: false, now: clock };

test("876.2: the tasks a coordinator finished count; the main agent's own, open, waived, old and dry-run ones don't", () => {
  const w = lead([
    task("a1b2c3d4-0001"),
    task("a1b2c3d4-0002", { closedBy: { at: iso(clock - 2 * hour), landedAt: iso(clock - 9 * hour), notice: "PRs landed" }, finishedAt: iso(clock - 2 * hour) }),
    task("a1b2c3d4-0003", { workingAgentId: "lead-agent" }),
    task("a1b2c3d4-0004", { workingAgentId: undefined }),
    task("a1b2c3d4-0005", { status: "working", finishedAt: undefined }),
    task("a1b2c3d4-0006", { status: "waived" }),
    task("a1b2c3d4-0007", { finishedAt: iso(clock - 100 * hour) }),
    task("a1b2c3d4-0008", { movedTo: { host: "other-box", at: iso(clock - hour) } }),
  ]);
  const done = coordinatorsDone(w, clock);
  assert.deepEqual(Object.keys(done).sort(), [`a1b2c3d4@${iso(clock - 2 * hour)}`, `a1b2c3d4@${iso(clock - hour)}`].sort(), "keys are id8@finishedAt");
  assert.equal(Object.keys(done).length, 2, "a coordinator's own done and Follow-up's landed-work close");
  // A dry-run close only logs: the task stays open, so nothing counts.
  assert.equal(Object.keys(coordinatorsDone(lead([task("a1b2c3d4-0009", { status: "waiting", finishedAt: undefined })]), clock)).length, 0);
  // A task done again after a reopen counts again (a new finishedAt).
  assert.notDeepEqual(Object.keys(coordinatorsDone(lead([task("a1b2c3d4-0001", { finishedAt: iso(clock - 5 * hour) })]), clock)), Object.keys(coordinatorsDone(lead([task("a1b2c3d4-0001")]), clock)));
});

test("876.2: scopes.json gives the main agent the finished tasks with or without PR news, only while the switch is on", () => {
  const state = { version: 1 as const, workspaces: [lead([task("a1b2c3d4-0001"), task("e5f6a7b8-0002")])] };
  const on = scopes(state, undefined, clock, undefined, undefined, undefined, true)["lead-agent"];
  assert.equal(on.rollup!.line, "", "no coordinator PRs: no PR part");
  assert.equal(Object.keys(on.rollup!.done!).length, 2);
  assert.equal(scopes(state, undefined, clock, undefined, undefined, undefined, false)["lead-agent"].rollup, undefined, "off: as before");
  assert.equal(scopes(state, undefined, clock)["lead-agent"].rollup, undefined, "off by default for callers that don't write scopes.json");
});

test("876.2: the turn end says how many tasks coordinators finished since the agent last heard, each once", () => {
  const done = { "a1b2c3d4@2026-01-01T00:00:00.000Z": "2026-01-01T00:00:00.000Z", "e5f6a7b8@2026-01-01T01:00:00.000Z": "2026-01-01T01:00:00.000Z" };
  const rollup = { line: "", prs: {}, done };
  const d = turnEndDecision({ ...base, rollup, rollupSaid: null, rollupDoneSaid: null });
  assert.equal(d.rollup, "2 tasks done by coordinators since your last turn.");
  assert.equal(d.any, true);
  assert.doesNotMatch(d.rollup!, NOT_A_STOP, "a finished task is news, never a stop");
  assert.equal(turnEndDecision({ ...base, rollup, rollupSaid: {}, rollupDoneSaid: done }).any, false, "heard already");
  assert.equal(turnEndDecision({ ...base, rollup, rollupDoneSaid: { "a1b2c3d4@2026-01-01T00:00:00.000Z": "x" } }).rollup, "1 task done by coordinators since your last turn.", "only the new one counts");
  assert.equal(turnEndDecision({ ...base, role: "contributor", rollup, rollupDoneSaid: null }).rollup, null, "the main agent's only");
  // With PR news, one line: the PRs, then the count. PR news alone keeps the old line.
  const prs = { line: "Coordinators' PRs: 1 green (example/app#42). Merges are yours.", prs: { "example/app#42": "green" as const }, done };
  assert.equal(turnEndDecision({ ...base, rollup: prs, rollupSaid: null, rollupDoneSaid: null }).rollup, `${prs.line} 2 tasks done by coordinators since your last turn.`);
  assert.equal(turnEndDecision({ ...base, rollup: prs, rollupSaid: null, rollupDoneSaid: done }).rollup, prs.line);
  assert.equal(turnEndDecision({ ...base, rollup: prs, rollupSaid: prs.prs, rollupDoneSaid: null }).rollup, "2 tasks done by coordinators since your last turn.", "the PR line isn't repeated");
});

test("876.2: the Stop hook passes what the agent heard, and its own watch keeps the count's receipt", async t => {
  process.env.FOLLOW_UP_HOOK_IMPORT = "1";
  // @ts-expect-error plain JS hook, generated into hook-source.ts
  const hook = await import("../server/agent-hook.mjs") as { stopDecision: (f: Record<string, unknown>) => { rollup: string | null; any: boolean } };
  const done = { "a1b2c3d4@2026-01-01T00:00:00.000Z": "2026-01-01T00:00:00.000Z" };
  const facts = { workspace: { id: "lead" }, contributor: false, root: true, brief: null, agentId: "lead-agent", turn: { startedAt: clock - 1000 }, synced: null, called: null, due: [], receipt: {}, now: clock, rollup: { line: "", prs: {}, done } };
  assert.equal(hook.stopDecision({ ...facts, rollupSaid: null }).rollup, "1 task done by coordinators since your last turn.");
  assert.equal(hook.stopDecision({ ...facts, rollupSaid: {}, rollupDoneSaid: done }).any, false);
  // The worker writing a watch's PR state into the same receipt keeps what the agent heard of finished tasks.
  const directory = await tempDir(t, "rollup-done-");
  await mkdir(join(directory, "hook-state"), { recursive: true });
  await writeFile(join(directory, "hook-state", "rollup-lead-agent.json"), JSON.stringify({ prs: {}, done, at: clock }));
  const store = trackPersistence(directory, new CheckWatches(directory, { snapshot: async () => ({ version: 1, workspaces: [] }) as never, agent: async () => ({ status: "idle", archived: false, workspaceId: "lead" }), quietSince: () => clock, now: () => clock }));
  await (store as unknown as { told(a: string, p: string, k: string): Promise<void> }).told("lead-agent", "example/app#42", "passed");
  const said = JSON.parse(await readFile(join(directory, "hook-state", "rollup-lead-agent.json"), "utf8"));
  assert.deepEqual(said.done, done);
  assert.deepEqual(said.prs, { "example/app#42": "green" });
});
