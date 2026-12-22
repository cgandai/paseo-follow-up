// pr-runs-take-the-least-busy-slot: Follow-up's PR jobs that hold a runner for minutes (ci.yml's tests, scale-live.yml's
// live) share four FIFO slots, follow-up-pr-runner-{a..d} (follow-up-leaves-runner-headroom, invariant 963). The slot
// used to come from the run number's last digit, so cancelled and quick runs left slots idle while others queued:
// 2026-12-22 02:56Z, slot b held one run with four queued behind it, a merge-train run among them, while a, c and d sat
// idle. Over 46 h before that, 48 % of slot jobs waited behind their own slot while another slot was idle (84 h).
//
// Each PR run's `slot` job runs this, one at a time in the shared short slot (follow-up-short-runner):
//   node scripts/pr-slot.mjs pick      -> `slot=<a..d>` in GITHUB_OUTPUT: the slot with the fewest running and queued
//                                         slot jobs, ties to the run number's digit (the old pick); any failure
//                                         falls back to the digit, never fails the job
//   node scripts/pr-slot.mjs confirm   -> waits until this job's step named `slot <x>` shows in the API, so the next
//                                         picker (which only starts once this job ends) reads this pick
// It reads only Actions data (actions: read; contents: read for the checkout). Nothing is cancelled or started again:
// the pick only names the group of a job that hasn't started.
import { appendFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const SLOTS = ["a", "b", "c", "d"];
/** The workflows whose PR jobs share the slots, and how to find the job that holds one. */
export const SLOT_WORKFLOWS = [
  { file: "ci.yml", holds: name => name === "tests" || name === "tests (draft, quick)" },
  { file: "scale-live.yml", holds: name => name === "scale-live" },
];
/** The `slot` job's name, and the step that records its pick (read back by every later picker). */
export const SLOT_JOB = "pr slot";
export const RECORD = /^slot ([a-d])$/;

/** The old pick, and the fallback: the run number's last digit (0/4/8 a, 1/5/9 b, 2/6 c, 3/7 d), as ci.yml's expression. */
export function digitSlot(runNumber) {
  const d = String(runNumber).slice(-1);
  return "048".includes(d) ? "a" : "159".includes(d) ? "b" : "26".includes(d) ? "c" : "d";
}

/**
 * The slot an active run's slot job holds or waits for, or null when it holds none:
 * - its slot-holding job finished (or was skipped, or doesn't exist): none;
 * - its `pr slot` job recorded a pick: that slot;
 * - its `pr slot` job is still to run: none yet (it queues behind this one in the short slot and picks after it);
 * - its `pr slot` job ended without a record (it failed or timed out: its group fell back to the digit), or the run has
 *   no `pr slot` job at all (a workflow from before this, e.g. a stale merge ref): the digit.
 * `jobs` are the run's GitHub job objects (name, status, steps).
 */
export function slotOf(run, jobs, holds) {
  const holder = jobs.find(j => holds(j.name));
  if (!holder || holder.status === "completed") return null;
  const picker = jobs.find(j => j.name === SLOT_JOB);
  if (!picker) return digitSlot(run.run_number);
  for (const step of picker.steps ?? []) {
    const m = RECORD.exec(step.name ?? "");
    if (m) return m[1];
  }
  return picker.status === "completed" ? digitSlot(run.run_number) : null;
}

/** The slot with the fewest running and queued slot jobs; a tie goes to `runNumber`'s digit, then to the first. */
export function pickSlot(taken, runNumber) {
  const load = Object.fromEntries(SLOTS.map(s => [s, 0]));
  for (const s of taken) if (s) load[s]++;
  const least = Math.min(...SLOTS.map(s => load[s]));
  const own = digitSlot(runNumber);
  const slot = load[own] === least ? own : SLOTS.find(s => load[s] === least);
  return { slot, load };
}

function client() {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!token || !repo) throw new Error("GITHUB_TOKEN and GITHUB_REPOSITORY are required");
  const api = async path => {
    const res = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`GET ${path}: ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res.json();
  };
  return api;
}

/** Every active PR run's slot, this run's excluded. One page of each workflow's latest PR runs: an active run is recent. */
export async function takenSlots(api, ownRunId) {
  const taken = [];
  for (const wf of SLOT_WORKFLOWS) {
    const runs = (await api(`actions/workflows/${wf.file}/runs?event=pull_request&per_page=100`)).workflow_runs ?? [];
    for (const run of runs.filter(r => r.status !== "completed" && String(r.id) !== String(ownRunId))) {
      const jobs = (await api(`actions/runs/${run.id}/jobs?filter=latest&per_page=100`)).jobs ?? [];
      taken.push(slotOf(run, jobs, wf.holds));
    }
  }
  return taken;
}

const output = (key, value) => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`); };

export async function pick() {
  const runNumber = Number(process.env.GITHUB_RUN_NUMBER);
  const fallback = digitSlot(runNumber);
  let slot = fallback;
  try {
    const { slot: s, load } = pickSlot(await takenSlots(client(), process.env.GITHUB_RUN_ID), runNumber);
    slot = s;
    console.log(`running and queued slot jobs: ${SLOTS.map(x => `${x} ${load[x]}`).join(", ")}; this run takes slot ${slot}${slot === fallback ? " (its digit's)" : ` (its digit's was ${fallback})`}`);
  } catch (e) {
    console.log(`::warning::couldn't read the slots (${String(e?.message ?? e).split("\n")[0]}); slot ${fallback} from the run number, as before`);
  }
  output("slot", slot);
  return slot;
}

/** Waits until this job's `slot <x>` step shows in the API (the next picker reads it), up to `tries` reads. */
export async function confirm({ tries = 15, waitMs = 2_000 } = {}) {
  const slot = process.env.SLOT;
  const want = `slot ${slot}`;
  try {
    const api = client();
    for (let i = 0; i < tries; i++) {
      const jobs = (await api(`actions/runs/${process.env.GITHUB_RUN_ID}/jobs?filter=latest&per_page=100`)).jobs ?? [];
      const mine = jobs.find(j => j.name === SLOT_JOB);
      if (mine?.steps?.some(s => s.name === want)) { console.log(`"${want}" shows in the API: the next pick counts this run`); return true; }
      if (i < tries - 1) await new Promise(r => setTimeout(r, waitMs));
    }
    console.log(`::warning::"${want}" didn't show in the API in time: a pick right after this may count this run in its digit's slot`);
  } catch (e) {
    console.log(`::warning::couldn't confirm "${want}" (${String(e?.message ?? e).split("\n")[0]})`);
  }
  return false;
}

// Resolved on both sides: import.meta.url is the real path, argv[1] the path as typed (a symlinked folder differs).
if ((() => { try { return !!process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } })()) {
  const mode = process.argv[2];
  // Never fails the job: a pick that can't read falls back to the digit, a confirm that can't see its step only warns.
  (mode === "pick" ? pick() : mode === "confirm" ? confirm() : Promise.reject(new Error(`usage: pr-slot.mjs pick|confirm (got ${mode})`)))
    .catch(e => { console.log(`::warning::${e.message}`); if (mode === "pick") output("slot", digitSlot(Number(process.env.GITHUB_RUN_NUMBER))); });
}
