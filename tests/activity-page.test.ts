import test from "node:test";
import assert from "node:assert/strict";
import { activityTone, followUpActivity, JOB_IDS, type JobRun } from "../shared/activity-page";
import { usageStats } from "../shared/usage-stats";
import { JobRuns } from "../server/job-runs";
import { tempDir } from "./support/store-temp-dir";

const NOW = Date.parse("2026-03-10T10:30:00Z");
const ai = (now: number) => usageStats([], { period: "window", now, window: null, machineWindowCostUsd: null, autoTurnsPerHour: 6, ctx: { overseerModel: "", rankerCadence: 60, summariesCap: 60, saved: {} as never, compassCadence: null, on: {}, enable_auto_sends_default: false, workspaces: {} } } as never);
const machine = { rssMb: 180, cpuPct: 0.4, paseoMemoryPct: 40, hostCpuPct: 12, level: "ok" as const, spans: [] };
const job = (id: JobRun["id"], o: Partial<JobRun> = {}): JobRun => ({ id, lastStartedAt: null, lastOkAt: null, lastFailedAt: null, failure: null, nextAt: null, running: false, runs: 0, failures: 0, heldBy: null, hours: [], ...o });
const page = (jobs: JobRun[], extra: Partial<Parameters<typeof followUpActivity>[0]> = {}) => followUpActivity({ period: "window", now: NOW, from: NOW - 3_600_000, jobs, on: {}, ai: ai(NOW), github: null, machine, log: [], workspaces: 3, ...extra });

test("activity: a fresh install says Starting up, and nothing is in Right now", () => {
  const p = page(JOB_IDS.map(id => job(id)), { workspaces: 0 });
  assert.equal(p.headline.title, "Starting up");
  assert.equal(p.attention.length, 0);
  assert.equal(p.jobs[0]!.last, "Not run yet");
});

test("activity: healthy reads Running normally with when it last checked", () => {
  const p = page([job("pr-check", { lastOkAt: NOW - 20_000, nextAt: NOW + 10_000, runs: 9 })]);
  assert.equal(p.headline.title, "Running normally");
  assert.match(p.headline.line, /^Checked 3 workspaces 20 s ago · next check in 10 s/);
});

test("activity: a failing job heads the page, red, with Retry; an off job folds into Off and never fails the page", () => {
  const p = page([job("summaries", { lastOkAt: NOW - 3 * 3_600_000, lastFailedAt: NOW - 60_000, failure: "The model didn't answer", nextAt: NOW + 540_000 }), job("ranker", { lastFailedAt: NOW - 60_000 })], { on: { ranker: false } });
  assert.equal(p.headline.tone, "failing");
  assert.match(p.headline.title, /^Summaries failing since/);
  assert.deepEqual(p.attention.map(a => a.action?.kind), ["retry"]);
  assert.deepEqual(p.off, ["AI priority"]);
  assert.equal(activityTone([job("ranker", { lastFailedAt: NOW })], { ranker: false }, false), "ok");
  assert.equal(activityTone([job("summaries", { lastFailedAt: NOW })], {}, false), "failing");
});

test("activity: the register keeps failing since across a save, and never keeps a URL", async t => {
  const dir = await tempDir(t, "job-runs-");
  let now = NOW;
  const a = new JobRuns({ dir, now: () => now });
  a.fail("summaries", new Error("GET https://example.com/x failed\nstack"));
  await a.flush();
  const b = new JobRuns({ dir, now: () => now }); await b.load();
  const s = b.list().find(j => j.id === "summaries")!;
  assert.equal(s.lastFailedAt, NOW);
  assert.equal(s.failure, "GET a link failed");
  now += 1000;
});
