import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { confirm, digitSlot, pick, pickSlot, slotOf, takenSlots, SLOT_JOB, SLOT_WORKFLOWS } from "../scripts/pr-slot.mjs";
import { fileTempDir } from "./support/store-temp-dir";

// pr-runs-take-the-least-busy-slot (2026-12-22): PR runner slots came from the run number's last digit alone. At 02:56Z
// slot b held one run with four queued behind it (a merge-train run among them) while a, c and d sat idle; over the 46 h
// before, 48 % of slot jobs waited behind their own slot while another slot was idle. Each PR run's slot job now picks
// the slot with the fewest running and queued slot jobs, ties and failures to the digit. Fictional run ids and numbers.
const holds = SLOT_WORKFLOWS[0]!.holds;
const live = SLOT_WORKFLOWS[1]!.holds;
type Job = { name: string; status: string; steps?: Array<{ name: string }> };
const picked = (slot: string, status = "completed"): Job => ({ name: SLOT_JOB, status, steps: [{ name: "Run actions/checkout" }, { name: "Run node scripts/pr-slot.mjs pick" }, { name: `slot ${slot}` }] });
const tests = (status: string, name = "tests"): Job => ({ name, status });

test("pr-runs-take-the-least-busy-slot: the slot with the fewest running and queued slot jobs; a tie keeps the digit's", () => {
  // 02:56Z: b holds one and queues three; run 4871 (digit b) went to the back of b. Now it takes a.
  assert.equal(digitSlot(4871), "b");
  assert.deepEqual(pickSlot(["b", "b", "b", "b"], 4871), { slot: "a", load: { a: 0, b: 4, c: 0, d: 0 } });
  assert.equal(pickSlot(["a", "b", "b", "c", "d", "d"], 4871).slot, "a", "a and c tie at one: the first of them, b being busier");
  assert.equal(pickSlot([], 4871).slot, "b", "all empty: the digit's, as before");
  assert.equal(pickSlot(["a", "b", "c", "d"], 4872).slot, "c", "a four-way tie: the digit's");
  assert.equal(pickSlot([null, null, "a"], 4870).slot, "b", "runs that hold nothing count for nothing");
});

test("pr-runs-take-the-least-busy-slot: what each active run counts for", () => {
  const run = { run_number: 4873 }; // digit d
  assert.equal(slotOf(run, [picked("a"), tests("queued")], holds), "a", "its recorded pick");
  assert.equal(slotOf(run, [picked("a"), tests("in_progress", "tests (draft, quick)")], holds), "a", "a quick run holds a slot too");
  assert.equal(slotOf(run, [tests("queued")], holds), "d", "no slot job (a workflow from before, e.g. a stale merge ref): the digit");
  assert.equal(slotOf(run, [{ name: SLOT_JOB, status: "completed", steps: [{ name: "Run node scripts/pr-slot.mjs pick" }] }, tests("pending")], holds), "d", "its slot job ended without a record (failed, timed out): the digit, where its group fell back");
  assert.equal(slotOf(run, [{ name: SLOT_JOB, status: "queued" }, tests("pending")], holds), null, "its slot job is still to run: it picks after this one");
  assert.equal(slotOf(run, [picked("a"), tests("completed")], holds), null, "its slot job finished (or was cancelled): holds nothing");
  assert.equal(slotOf(run, [picked("a")], holds), null, "no slot-holding job");
  assert.equal(slotOf(run, [picked("c"), { name: "scale-live", status: "queued" }], live), "c", "Scale live's live job");
  assert.equal(slotOf(run, [{ name: "scale-live (waits for ready-to-merge)", status: "completed" }], live), null, "a skipped Scale live holds nothing");
});

/** A fake Actions API: runs per workflow file, jobs per run id. Logs every path read. */
function fakeApi(runs: Record<string, Array<{ id: number; run_number: number; status: string }>>, jobs: Record<number, Job[]>) {
  const reads: string[] = [];
  const api = async (path: string) => {
    reads.push(path);
    let m = /^actions\/workflows\/([\w.-]+)\/runs\?/.exec(path);
    if (m) return { workflow_runs: runs[m[1]!] ?? [] };
    m = /^actions\/runs\/(\d+)\/jobs\?/.exec(path);
    if (m) return { jobs: jobs[Number(m[1])] ?? [] };
    throw new Error(`unexpected ${path}`);
  };
  return { api, reads };
}

test("pr-runs-take-the-least-busy-slot: both workflows count, finished runs and this run don't", async () => {
  const { api, reads } = fakeApi(
    {
      "ci.yml": [
        { id: 7101, run_number: 4871, status: "in_progress" }, // this run
        { id: 7102, run_number: 4869, status: "in_progress" },
        { id: 7103, run_number: 4865, status: "queued" },
        { id: 7104, run_number: 4861, status: "completed" }, // cancelled: never read
        { id: 7105, run_number: 4860, status: "in_progress" },
      ],
      "scale-live.yml": [{ id: 7201, run_number: 3027, status: "in_progress" }],
    },
    {
      7102: [picked("b"), tests("in_progress")],
      7103: [tests("pending")], // an old run: its digit, b
      7105: [picked("a"), tests("completed")], // its tests ended, the run is still going: holds nothing
      7201: [picked("d"), { name: "scale-live", status: "in_progress" }],
    },
  );
  const taken = await takenSlots(api, 7101);
  assert.deepEqual(taken, ["b", "b", null, "d"]);
  assert.equal(pickSlot(taken, 4871).slot, "a");
  assert.ok(!reads.some(r => r.includes("/7101/") || r.includes("/7104/")), "this run and a finished one are never read");
  assert.ok(reads.every(r => !/cancel|rerun/.test(r)), "reads only");
});

async function withEnv<T>(env: Record<string, string | undefined>, fetchImpl: typeof fetch, fn: () => Promise<T>): Promise<T> {
  const saved = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  const savedFetch = globalThis.fetch;
  Object.assign(process.env, env);
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k];
  globalThis.fetch = fetchImpl;
  try { return await fn(); } finally {
    globalThis.fetch = savedFetch;
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("pr-runs-take-the-least-busy-slot: a read that fails falls back to the digit and never fails the job", async () => {
  const dir = fileTempDir("pr-slot-");
  const out = join(dir, "out");
  const methods: string[] = [];
  const env = { GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "acme/app", GITHUB_RUN_ID: "7101", GITHUB_RUN_NUMBER: "4871", GITHUB_OUTPUT: out };
  const slot = await withEnv(env, (async (_u: string, init?: RequestInit) => { methods.push(init?.method ?? "GET"); return json({ message: "Resource not accessible by integration" }, 403); }) as typeof fetch, () => pick());
  assert.equal(slot, "b");
  assert.equal(readFileSync(out, "utf8"), "slot=b\n");
  // With the reads working, the same run takes the idle slot.
  const out2 = join(dir, "out2");
  const ok = await withEnv({ ...env, GITHUB_OUTPUT: out2 }, (async (u: string, init?: RequestInit) => {
    methods.push(init?.method ?? "GET");
    if (u.includes("/workflows/ci.yml/")) return json({ workflow_runs: [{ id: 7102, run_number: 4869, status: "in_progress" }] });
    if (u.includes("/workflows/")) return json({ workflow_runs: [] });
    return json({ jobs: [picked("b"), tests("in_progress")] });
  }) as typeof fetch, () => pick());
  assert.equal(ok, "a");
  assert.equal(readFileSync(out2, "utf8"), "slot=a\n");
  assert.deepEqual([...new Set(methods)], ["GET"], "never writes: nothing cancelled, rerun or started");
});

test("pr-runs-take-the-least-busy-slot: the pick ends only once its record shows, so the next picker counts it", async () => {
  let reads = 0;
  const env = { GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "acme/app", GITHUB_RUN_ID: "7101", SLOT: "c" };
  // The API shows the step on the third read.
  const shown = await withEnv(env, (async () => { reads++; return json({ jobs: [reads < 3 ? { name: SLOT_JOB, status: "in_progress", steps: [{ name: "Run node scripts/pr-slot.mjs pick" }] } : picked("c", "in_progress")] }); }) as typeof fetch, () => confirm({ tries: 5, waitMs: 1 }));
  assert.equal(shown, true);
  assert.equal(reads, 3);
  // Never shows, or can't be read: a warning, never a failed job.
  assert.equal(await withEnv(env, (async () => json({ jobs: [] })) as typeof fetch, () => confirm({ tries: 3, waitMs: 1 })), false);
  assert.equal(await withEnv(env, (async () => json({}, 500)) as typeof fetch, () => confirm({ tries: 3, waitMs: 1 })), false);
});

// The workflows: each slot-holding job takes the pick or the digit, runs whatever the slot job did, and the required
// verify reads only the tests and the round, so its result is the same when the slot job fails, times out or is skipped.
const wf = (name: string) => readFileSync(`.github/workflows/${name}`, "utf8");
const jobs = (yaml: string) => [...(yaml.split(/^jobs:\n/m)[1] ?? "").matchAll(/^  ([\w-]+):\n((?:(?: {4}.*)?\n)*)/gm)].map(([, id, body]) => ({ id: id!, body: body! }));
const field = (body: string, key: string) => body.match(new RegExp(`^ {4}${key}: (.+)$`, "m"))?.[1] ?? null;
const DIGIT = "(endsWith(format('{0}', github.run_number), '0') || endsWith(format('{0}', github.run_number), '4') || endsWith(format('{0}', github.run_number), '8')) && 'a' || (endsWith(format('{0}', github.run_number), '1') || endsWith(format('{0}', github.run_number), '5') || endsWith(format('{0}', github.run_number), '9')) && 'b' || (endsWith(format('{0}', github.run_number), '2') || endsWith(format('{0}', github.run_number), '6')) && 'c' || 'd'";

test("pr-runs-take-the-least-busy-slot: the slot job is seconds long, read-only, in the short slot, and nothing waits on its success", () => {
  for (const [file, holder] of [["ci.yml", "tests"], ["scale-live.yml", "live"]] as const) {
    const all = jobs(wf(file));
    const slot = all.find(j => j.id === "slot")!;
    assert.ok(slot, `${file} has the slot job`);
    assert.equal(field(slot.body, "name"), SLOT_JOB);
    assert.match(slot.body, /^ {4}permissions:\n {6}contents: read\n {6}actions: read\n {4}concurrency:/m, `${file}: actions: read and contents: read, nothing more`);
    assert.match(slot.body, /^ {4}concurrency:\n {6}group: follow-up-short-runner\n {6}queue: max$/m);
    assert.ok(Number(field(slot.body, "timeout-minutes")) <= 2, `${file}: a short timeout`);
    assert.match(slot.body, /persist-credentials: false/);
    for (const uses of slot.body.matchAll(/uses: (\S+)/g)) assert.match(uses[1]!, /@[0-9a-f]{40}$/, `${file}: ${uses[1]} pinned by SHA`);
    assert.match(slot.body, /- id: pick\n {8}run: node scripts\/pr-slot\.mjs pick\n/);
    assert.match(slot.body, /- name: slot \$\{\{ steps\.pick\.outputs\.slot \}\}\n {8}run: node scripts\/pr-slot\.mjs confirm\n/, "the record step, read back by the next picker");
    assert.match(slot.body, /^ {6}slot: \$\{\{ steps\.pick\.outputs\.slot \}\}$/m);
    const h = all.find(j => j.id === holder)!;
    assert.equal(field(h.body, "needs"), "slot");
    assert.match(h.body, new RegExp(`format\\('follow-up-pr-runner-\\{0\\}', needs\\.slot\\.outputs\\.slot \\|\\| \\(${DIGIT.replace(/[()|'{}.,]/g, c => `\\${c}`)}\\)\\)`), `${file} ${holder}: the pick, else the digit`);
    // A job whose if has no status function gets success(), which reads every job before it, the slot job included:
    // everything after the slot job says !cancelled() itself, so a failed pick never skips it.
    const after = new Set(["slot"]);
    for (let grew = true; grew;) {
      grew = false;
      for (const j of all) {
        const needs = (field(j.body, "needs") ?? "").replace(/[[\]]/g, "").split(",").map(s => s.trim()).filter(Boolean);
        if (!after.has(j.id) && needs.some(n => after.has(n))) { after.add(j.id); grew = true; }
      }
    }
    after.delete("slot");
    assert.ok(after.size > 0);
    for (const id of after) assert.match(field(all.find(j => j.id === id)!.body, "if") ?? "", /^\$\{\{ !cancelled\(\)/, `${file} ${id}: runs whatever the slot job did`);
  }
  const ci = jobs(wf("ci.yml"));
  const gate = ci.find(j => j.id === "gate")!;
  assert.equal(field(gate.body, "needs"), "[tests, paired]", "verify reads the tests and the round, never the slot job");
  assert.doesNotMatch(gate.body, /needs\.slot/);
  assert.equal(field(ci.find(j => j.id === "slot")!.body, "if"), "github.event_name == 'pull_request'", "a push takes no slot");
  const script = readFileSync("scripts/pr-slot.mjs", "utf8");
  assert.doesNotMatch(script, /method:|\/cancel|\/rerun|workflow_dispatch|dispatches/, "the pick only reads");
});
