#!/usr/bin/env node
// over-budget-is-paired: verify's test:scale read idle or peak over its budget (scale-check wrote the over-budget legs to
// the file SCALE_PAIRED_FALLBACK names instead of failing), so judge those legs once more on this runner: build the PR's
// base next to the checkout and read both trees, base, head, base, head, all fresh (scale-budget.mjs pairOrder), then pairedVerdict per
// over-budget leg. One round, no retries; a leg whose two pairs split or read close under the limit reads two more pairs
// and is judged by their median and mean (pairs-that-disagree-read-more). The peak compares each read's cold-start mean. Exit 0:
// every over-budget leg read as this runner's level. Exit 1: a step, or too few pairs to tell (an over-budget reading never passes unconfirmed).
//
//   node scripts/scale-paired.mjs <reading.json>
//
// Base: scale-budget.mjs pairedBase (a PR's merge ref: its first parent; a push to main or release/**: the branch's tip
// before the push, the release's stable tag, or HEAD^; never HEAD itself, which fails the round). Each tree runs its own scale-check with test:scale's
// arguments; without the peak budget when only idle is judged (the cold starts follow the idle window and don't move it).
import { execFile, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { deadline, killGroup } from "./deadline.mjs";
import { budgetLine, moreSettled, pairedBase, pairOrder, pairedLine, pairedVerdict, roundReadings, scaleDiagReadings } from "./scale-budget.mjs";

const exec = promisify(execFile);
// Deadlines from CI's real durations (2026-12-17, 170 verify jobs): a plain read took ~8 to 12.5 min, npm ci of the base
// under a minute, and a round reads at most 2 × SPLIT_PAIRS times. Each read's is above scale-check's own (25 min), so
// a stuck read reports scale-check's phase first; the round's sits under the step's timeout-minutes (110 in ci.yml).
const READ_DEADLINE_MIN = 28;
const NPM_CI_DEADLINE_MIN = 10;
const ROUND_DEADLINE_MIN = 105;
const git = async (...args) => (await exec("git", args)).stdout.trim();
const first = JSON.parse(readFileSync(process.argv[2], "utf8"));
const legs = Object.keys(first.legs);

const parents = (await git("rev-list", "--parents", "-n", "1", "HEAD")).split(" ").slice(1);
const head = await git("rev-parse", "HEAD");
const event = process.env.GITHUB_EVENT_NAME ?? ""; const ref = process.env.GITHUB_REF ?? "";
const before = process.env.PAIRED_BEFORE || null;
const beforeIsAncestor = !!before && !/^0+$/.test(before) && await exec("git", ["merge-base", "--is-ancestor", before, "HEAD"]).then(() => true, () => false);
const releaseTag = event === "push" && /^refs\/heads\/release\//.test(ref) ? await git("describe", "--tags", "--abbrev=0", "--match", "v[0-9]*", "--exclude", "*-*", "HEAD^").then(t => git("rev-parse", `${t}^{commit}`), () => null) : null;
const mergeBase = event === "push" || parents.length > 1 ? null : await git("merge-base", "origin/main", "HEAD").catch(() => null);
const { base, from, error } = pairedBase({ event, ref, head, parents, before, beforeIsAncestor, releaseTag, mergeBase });
for (const leg of legs) console.log(budgetLine({ leg, ...first.legs[leg] }));
if (error) { console.error(`::error::${error}`); process.exit(1); }
const baseDir = join(process.env.RUNNER_TEMP || tmpdir(), "scale-paired-base");
console.log(`Reading base ${base.slice(0, 8)} (${from}) and this commit (${head.slice(0, 8)}) on this runner, once, for: ${legs.join(", ")}.`);

const started = Date.now();
// measurement-steps-say-where-they-stuck (scripts/deadline.mjs): every child has its own deadline and the round one over
// them all, each line naming the phase. 2026-12-17: #1024's round read more (npm ci and eight reads, ~80 min) and was
// cancelled by hand at 73 min, its log silent about whether a read was stuck; it was still reading.
let phase = "building the base";
let child = null;
deadline({ minutes: ROUND_DEADLINE_MIN, what: "scale-paired (the same-runner round)", phase: () => phase, onTimeout: () => killGroup(child) });
await git("worktree", "add", "--detach", baseDir, base);
await run("npm", ["ci", "--no-audit", "--no-fund"], baseDir, false, { minutes: NPM_CI_DEADLINE_MIN, what: "npm ci of the base" });

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const args = pkg.scripts["test:scale"].replace(/^node scripts\/scale-check\.mjs\s*/, "").split(/\s+/);
const runArgs = legs.includes("peak") ? args : args.filter((a, i) => a !== "--rss-budget" && args[i - 1] !== "--rss-budget");

// verify's own head reading started the round; it is never one of its pairs (pairOrder says why).
const reads = [];
await read(pairOrder());
async function read(order, settled = () => false) {
  for (const tree of order) {
    console.log(`SCALE-PAIRED-TREE ${tree}`);
    phase = `read ${reads.length + 1} (${tree}), ${reads.length} done`;
    const out = await run("node", ["scripts/scale-check.mjs", ...runArgs, "--budgets-report-only"], tree === "base" ? baseDir : process.cwd(), true, { minutes: READ_DEADLINE_MIN, what: `scale-paired's read ${reads.length + 1} (${tree})` });
    const [r] = scaleDiagReadings(out);
    reads.push({ tree, idleMb: r?.idleMb ?? null, peakMb: r?.peakMb ?? null, roundPeakMb: r?.roundPeakMb ?? null, inPhase: r ? r.inPhase : false });
    if (settled()) { console.log(`The last pair can't change any leg's verdict (moreSettled): stopping after ${reads.length} reads.`); return; }
  }
}
let readings = roundReadings(first, reads);
let verdicts = legs.map(leg => pairedVerdict(readings, { leg }));
// pairs-that-disagree-read-more: a leg whose first pairs split, or read close under the limit, reads up to SPLIT_PAIRS pairs.
if (verdicts.some(v => v.more)) {
  for (const v of verdicts.filter(v => v.more)) console.log(pairedLine(v));
  await read(pairOrder(), () => moreSettled(roundReadings(first, reads), legs));
  readings = roundReadings(first, reads);
  verdicts = legs.map(leg => pairedVerdict(readings, { leg }));
}
const minutes = Math.round((Date.now() - started) / 60_000);
console.log(`scale-paired ${JSON.stringify({ base, head, readings, verdicts, minutes })}`);
for (const v of verdicts) (v.over ? console.error : console.log)(`${v.over ? "::error::" : ""}${pairedLine(v)}`);
console.log(`The same-runner round took ${minutes} min.`);
if (verdicts.some(v => v.over)) process.exitCode = 1;

// A child runs in its own process group (detached), so a deadline ends it with everything it started (a daemon, a worker).
// One that reached its deadline fails the round with timeoutLine, never a reading of null (an incomplete pair).
function run(cmd, argv, cwd, capture, limit) {
  return new Promise((resolve, reject) => {
    const p = child = spawn(cmd, argv, { cwd, detached: true, stdio: ["ignore", capture ? "pipe" : "inherit", capture ? "pipe" : "inherit"], env: { ...process.env, SCALE_PAIRED_FALLBACK: "" } });
    const stop = deadline({ minutes: limit.minutes, what: limit.what, phase: () => phase, onTimeout: () => killGroup(p), exit: () => reject(new Error(`${limit.what} timed out after ${limit.minutes} min`)) });
    let out = "";
    if (capture) for (const s of [p.stdout, p.stderr]) s.on("data", d => { out += d; process.stdout.write(d); });
    p.on("error", e => { stop.clear(); reject(e); });
    p.on("close", code => {
      stop.clear(); child = null;
      if (stop.fired) return;
      // scale-check's own deadline (exit 124) printed where it stuck; the round stops there.
      if (code === 124) reject(new Error(`${limit.what} reached scale-check's deadline`));
      else if (capture || code === 0) resolve(out);
      else reject(new Error(`${cmd} ${argv.join(" ")} exited ${code} in ${cwd}`));
    });
  });
}
