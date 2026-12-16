import test from "node:test";
import assert from "node:assert/strict";
import { taskStatus, taskAgentStates, claimsWorking } from "../shared/task-status";
import { jobEndedUnheard, moverAgentIds, movingView, taskBacking, waitsForText, ENDED_JOB_IDLE_MS } from "../shared/task-movers";
import { EndedJobs } from "../server/task-movers";
import { INVARIANTS } from "../shared/status-invariants";
import { updateObligation } from "../server/obligations";
import type { Obligation, Workspace } from "../shared/model";
import { pr, snapshot, workspace } from "./fixtures";

/**
 * working-means-something-is-moving and waiting-is-working-only-while-the-wait-is-alive (2026-12-16). Every string
 * and number here is invented; the shapes are the day's: 54 open task chains, 16 of them with a builder at work, 19
 * stopped (the coordinator idle, its builder idle or closed, nothing running), of which 7 still counted a background
 * job that had ended during a Session Guard pause.
 */
const now = Date.parse("2026-12-16T16:24:00Z");
const ago = (min: number) => new Date(now - min * 60_000).toISOString();
type Row = { id: string; status: string; title: string; parentAgentId?: string | null; updatedAt?: string; backgroundWork?: { count: number } | null; archivedAt?: string | null };
const task = (id: string, patch: Partial<Obligation> = {}): Obligation => ({ id, title: `Make the ${id} faster`, status: "working", afterPrs: [], evidence: "", enable_follow_up: false, revision: 1, ...patch });
const inv = (id: string) => INVARIANTS.find(i => i.id === id)!;
const check = (w: Workspace, ids = ["working-means-something-is-moving", "waiting-is-working-only-while-the-wait-is-alive", "a-queue-claim-is-a-fact", "a-task-only-says-working-when-its-agent-is"]) => ids.map(id => inv(id).check(w, now)).filter(Boolean);

/** The day's shape: coordinators own tasks, builders are linked to them and sit below them. */
function day() {
  const obligations: Obligation[] = [];
  const agents: Row[] = [{ id: "main", status: "idle", title: "Main", updatedAt: ago(3) }];
  const tails: Record<string, unknown[]> = {};
  const live: string[] = []; const dead: string[] = []; const endedJob: string[] = [];
  for (let i = 0; i < 54; i++) {
    const id = `task-${String(i).padStart(2, "0")}`;
    const coord = `coord-${i}`; const builder = `build-${i}`;
    if (i < 16) {
      // Live: the coordinator is idle between messages, its builder runs.
      agents.push({ id: coord, status: "idle", title: `Coordinator ${i}`, parentAgentId: "main", updatedAt: ago(12) }, { id: builder, status: "running", title: `Builder ${i}`, parentAgentId: coord, updatedAt: ago(1) });
      obligations.push(task(id, { workingAgentId: coord, linked: [{ agentId: builder, title: `Builder ${i}`, at: ago(40) }] }));
      live.push(id);
    } else if (i < 35) {
      dead.push(id);
      if (i < 23) {
        // Dead but still counted at work: the coordinator's render job ended in a Guard pause, its answer cancelled.
        agents.push({ id: coord, status: "idle", title: `Coordinator ${i}`, parentAgentId: "main", updatedAt: ago(30), backgroundWork: { count: 1 } }, { id: builder, status: "closed", title: `Builder ${i}`, parentAgentId: coord, updatedAt: ago(50) });
        tails[coord] = [{ type: "assistant_message", text: "Started the render." }, { type: "tool_call", name: "task_notification", status: "failed" }];
        endedJob.push(id);
      } else {
        // Dead: the builder stopped idle (or closed) and nothing runs.
        agents.push({ id: coord, status: "idle", title: `Coordinator ${i}`, parentAgentId: "main", updatedAt: ago(25) }, { id: builder, status: i % 2 ? "idle" : "closed", title: `Builder ${i}`, parentAgentId: coord, updatedAt: ago(22) });
      }
      obligations.push(task(id, { workingAgentId: coord, linked: [{ agentId: builder, title: `Builder ${i}`, at: ago(90) }], updatedAt: ago(60) }));
    } else {
      // The rest wait on a PR or the developer: not working rows.
      obligations.push(task(id, { status: i % 2 ? "waiting" : "pending" }));
    }
  }
  return { obligations, agents, tails, live, dead, endedJob };
}

async function read(shape: ReturnType<typeof day>, movers: boolean): Promise<Workspace> {
  const w = workspace({ mainAgentId: "main", prs: [], obligations: shape.obligations.map(o => ({ ...o })) });
  const children = (id: string) => shape.agents.filter(a => a.parentAgentId === id).map(a => a.id);
  const named = w.obligations.flatMap(o => o.status === "working" && o.workingAgentId ? [o.workingAgentId] : []);
  const ids = movers ? [...new Set([...named, ...moverAgentIds(w, children)])] : named;
  const rows = shape.agents.map(a => ({ ...a, labels: {}, pendingPermissions: [], activeTurn: null, lastUserMessageAt: null, createdAt: ago(100), provider: "claude", cwd: "/repo" }));
  let ended = new Set<string>();
  if (movers) {
    const jobs = new EndedJobs(async id => shape.tails[id] ?? [], () => now);
    // At most ENDED_READS_AT_ONCE reads start per pass: a few passes (ticks) read them all.
    for (let pass = 0; pass < 4; pass++) { jobs.ended(rows); while (jobs.busy) await new Promise(r => setImmediate(r)); }
    ended = jobs.ended(rows);
  }
  w.taskAgents = taskAgentStates(ids, rows, movers ? { ended, paused: new Set() } : undefined);
  if (!movers) w.taskMovers = false;
  return w;
}

test("working-means-something-is-moving: the 16:24Z shape, 19 dead chains read stopped and 16 live ones name their builder", async () => {
  const shape = day();
  const before = await read(shape, false);
  const row = (w: Workspace, id: string) => taskStatus(w.obligations.find(o => o.id === id)!, w, w.taskAgents ?? {}, now);
  // Today (and with the switch off): 7 dead chains claim working, the live ones read like the dead ones.
  assert.equal(shape.dead.filter(id => claimsWorking(row(before, id).text)).length, 7, "dead chains that read working before");
  assert.ok(shape.live.every(id => /^Coordinator \d+ idle$/.test(row(before, id).text)), "a live chain reads like a dead one before");

  const after = await read(shape, true);
  for (const id of shape.dead) {
    const r = row(after, id);
    // A builder that stopped is named; a coordinator whose job ended unheard is named with that.
    assert.match(r.text, shape.endedJob.includes(id) ? /^Stopped 30m ago · Coordinator \d+ idle, its job ended$/ : /^Stopped \d+m ago · Builder \d+ (idle|closed)$/, `${id}: ${r.text}`);
    assert.ok(!claimsWorking(r.text) && r.tone !== "working", `${id} must not read working: ${r.text}`);
  }
  for (const id of shape.live) assert.match(row(after, id).text, /^Builder \d+ working$/, id);
  assert.equal(shape.dead.filter(id => claimsWorking(row(after, id).text)).length, 0);
  assert.deepEqual(check(after), []);
  // workspace_status carries the same rows (agent parity).
  const moving = movingView(after, o => taskStatus(o, after, after.taskAgents ?? {}, now).text, now);
  assert.equal(moving.filter(m => m.row.startsWith("Stopped")).length, 19);
  assert.ok(moving.filter(m => m.row.startsWith("Stopped")).every(m => m.stoppedSince && m.movers.length === 0));
});

test("waiting-is-working-only-while-the-wait-is-alive: a job that ended inside a hold no longer reads as work", async () => {
  const rows = [{ id: "render", status: "idle", title: "Render pass", updatedAt: ago(20), backgroundWork: { count: 1 }, labels: {}, pendingPermissions: [], activeTurn: null, lastUserMessageAt: null }];
  const w = workspace({ prs: [], obligations: [task("t-render", { workingAgentId: "render", updatedAt: ago(35) })] });
  // Before: the stale count alone reads working.
  w.taskAgents = taskAgentStates(["render"], rows);
  assert.equal(taskStatus(w.obligations[0], w, w.taskAgents, now).text, "Render pass working");
  // The end is in the timeline with nothing after it: the answering turn was cancelled.
  const tail = [{ type: "user_message", text: "Render the five scenes" }, { type: "tool_call", name: "shell" }, { type: "tool_call", name: "task_notification", status: "failed" }];
  const reads: string[] = [];
  const jobs = new EndedJobs(async id => { reads.push(id); return tail; }, () => now);
  assert.deepEqual([...jobs.ended(rows)], [], "the first pass starts the read and doesn't wait for it");
  while (jobs.busy) await new Promise(r => setImmediate(r));
  const ended = jobs.ended(rows);
  assert.deepEqual([...ended], ["render"]);
  jobs.ended(rows);
  assert.deepEqual(reads, ["render"], "one read per activity stamp");
  w.taskAgents = taskAgentStates(["render"], rows, { ended, paused: new Set() });
  assert.deepEqual(w.taskAgents.render, { title: "Render pass", state: "idle", since: ago(20), jobEnded: true });
  const r = taskStatus(w.obligations[0], w, w.taskAgents, now);
  assert.equal(r.text, "Stopped 20m ago · Render pass idle, its job ended");
  assert.deepEqual(check(w), []);
  // A job whose end was answered, or an agent that moved in the last few minutes, still reads at work and isn't read.
  assert.equal(jobEndedUnheard([...tail, { type: "assistant_message", text: "Two scenes failed; rerunning them." }]), false);
  const fresh = new EndedJobs(async () => { throw new Error("must not read"); }, () => now);
  assert.deepEqual([...fresh.ended([{ ...rows[0], updatedAt: new Date(now - ENDED_JOB_IDLE_MS + 60_000).toISOString() }])], []);
  assert.deepEqual([...fresh.ended([{ ...rows[0], status: "running" }])], []);
  assert.ok(!fresh.busy);
  // A forged state the invariant catches.
  const forged = { ...w, taskAgents: { render: { title: "Render pass", state: "working" as const, jobEnded: true as const } } };
  assert.match(inv("waiting-is-working-only-while-the-wait-is-alive").check(forged, now) ?? "", /job ended unheard/);
});

test("working-means-something-is-moving: PR checks, the merge queue, questions, pauses and outside waits move a task", () => {
  const base = (o: Partial<Obligation>, patch: Partial<Workspace> = {}) => workspace({ repo: "example/app", prs: [pr({ key: "example/app#7", number: 7, snapshot: snapshot({ checksRunning: true }) })], obligations: [task("t1", { workingAgentId: "coord", ...o })], taskAgents: { coord: { title: "Coordinator", state: "idle", since: ago(40) } }, ...patch });
  const line = (w: Workspace) => taskStatus(w.obligations[0], w, w.taskAgents ?? {}, now);
  assert.equal(line(base({ afterPrs: ["example/app#7"] })).text, "PR #7 · checks running");
  assert.equal(line(base({})).text, "Stopped 40m ago · Coordinator idle");
  assert.equal(line(base({ waitsFor: { url: "https://github.com/acme/engine/issues/88", at: ago(5) } })).text, "Waits for acme/engine#88");
  assert.equal(line(base({}, { questions: [{ id: "Q4", taskId: "t1", answer: null, closed: null } as never] })).text, "Waits on you (Q4)");
  assert.equal(line(base({}, { taskAgents: { coord: { title: "Coordinator", state: "idle", paused: true } } })).text, "Paused by Session Guard");
  // A long build shows its movement.
  const w = base({ afterPrs: ["example/app#7", "example/app#8"], linked: [{ agentId: "b1", title: "Builder", at: ago(9) }] }, { prs: [pr({ key: "example/app#7", number: 7, snapshot: snapshot({ state: "MERGED" }) }), pr({ key: "example/app#8", number: 8 })], taskAgents: { coord: { title: "Coordinator", state: "idle" }, b1: { title: "Builder", state: "working", parentAgentId: "coord" } } });
  assert.deepEqual(line(w), { text: "Builder working · 1 of 2 PRs merged", tone: "working", agentId: "b1", link: "Open agent" });
  // A builder linked to another task moves that one, not its coordinator's others.
  const two = workspace({ prs: [], obligations: [task("t1", { workingAgentId: "coord" }), task("t2", { workingAgentId: "coord", linked: [{ agentId: "b2", title: "Other builder", at: ago(3) }] })], taskAgents: { coord: { title: "Coordinator", state: "idle" }, b2: { title: "Other builder", state: "working", parentAgentId: "coord" } } });
  assert.equal(taskBacking(two.obligations[0], two, two.taskAgents!, now).leaf, null);
  assert.equal(taskBacking(two.obligations[1], two, two.taskAgents!, now).leaf, "b2");
  assert.deepEqual(check(two), []);
  // The switch off: the recorded agent's line, as before.
  assert.equal(line({ ...base({ afterPrs: ["example/app#7"] }), taskMovers: false }).text, "Coordinator idle");
  assert.equal(waitsForText("https://gitlab.com/acme/engine/-/merge_requests/12"), "acme/engine#12");
});

test("a-queue-claim-is-a-fact: a PR is with an agent only when that agent registered it and runs", () => {
  const w = (state: "working" | "idle", registeredAgentId?: string) => workspace({ repo: "example/app", prs: [pr({ key: "example/app#7", number: 7, snapshot: snapshot({ checksPending: false }), ...(registeredAgentId ? { registeredAgentId } : {}) })], obligations: [task("t1", { workingAgentId: "coord", afterPrs: ["example/app#7"] })], taskAgents: { coord: { title: "Coordinator", state: "idle" }, captain: { title: "Merge captain", state } } });
  const line = (x: Workspace) => taskStatus(x.obligations[0], x, x.taskAgents ?? {}, now).text;
  assert.equal(line(w("working", "captain")), "PR #7 · with Merge captain");
  assert.equal(line(w("idle", "captain")), "Stopped · Coordinator idle", "an idle holder moves nothing");
  assert.equal(line(w("working")), "Stopped · Coordinator idle", "an unregistered agent is never named");
  for (const x of [w("working", "captain"), w("idle", "captain"), w("working")]) assert.deepEqual(check(x), []);
});

test("update_obligation waitsFor: a link sets it, the same link keeps its time, null clears it", () => {
  const w = workspace({ prs: [], obligations: [] });
  const o = updateObligation(w, { title: "Wait for the upstream fix", status: "waiting", afterPrs: [], evidence: "Filed upstream", waitsFor: "https://github.com/acme/engine/pull/41" } as never);
  assert.equal(o.waitsFor?.url, "https://github.com/acme/engine/pull/41");
  const at = o.waitsFor!.at;
  updateObligation(w, { id: o.id, status: "waiting", waitsFor: "https://github.com/acme/engine/pull/41" } as never);
  assert.equal(o.waitsFor?.at, at);
  assert.equal(taskStatus(o, w, {}, now).text, "Waits for acme/engine#41");
  updateObligation(w, { id: o.id, status: "waiting", waitsFor: null } as never);
  assert.equal(o.waitsFor, undefined);
});
