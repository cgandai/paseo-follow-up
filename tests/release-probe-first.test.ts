import test from "node:test";
import assert from "node:assert/strict";
import { chmod, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import * as b from "../scripts/scale-budget.mjs";
import { fileTempDir } from "./support/store-temp-dir";

// a-release-probe-goes-first (invariant 1150, 2026-12-21): v2.10.0-beta.4's probe sat 40 min behind two others in the
// shared probe runner slots (follow-up-leaves-runner-headroom), never finished inside the release's wait, and the beta
// went out on SKIP_DRIFT_OK. A release's --release-check now cancels every run ahead of its probe that has no leg
// started, drops the ones a newer probe covers, and starts the rest again behind it. Fictional shas and run ids.
const BASE = b.SCALE_PROBE_BASE;
const OLD = "c0ffee0000000000000000000000000000000001"; // an earlier commit of main
const MID = "c0ffee0000000000000000000000000000000002"; // a later earlier commit of main
const HEAD = "c0ffee0000000000000000000000000000000003"; // main's head, the release's
const OFF = "decaf00000000000000000000000000000000004"; // a commit off main (someone's branch)
const ANCESTORS = [OLD, MID]; // of HEAD

const diag = (peakMb: number, idleMb: number) => `scale-diag ${JSON.stringify({ judgedPeakMb: peakMb, idleMedianMb: idleMb, idleInPhase: true })}`;
const noise = [-4, 3, 0, 5].map((l, i) => `PROBE-TREE base\n${diag(b.CI_PEAK_P50_MB + l, 240 + l)}\nPROBE-TREE head\n${diag(b.CI_PEAK_P50_MB + l + [1, -1, 2, 0][i]!, 240 + l)}`);

type Leg = "queued" | "in_progress" | "completed";
type Run = { id: number; wf: string; title: string; status: string; conclusion?: string | null; legs: Leg[]; head_branch?: string; /** what a re-read right before the cancel finds (a leg started meanwhile) */ reread?: { status: string; legs: Leg[] } };
const probe = (id: number, base: string, head: string, legs: Leg[] = ["queued", "queued", "queued", "queued"], extra: Partial<Run> = {}): Run =>
  ({ id, wf: "scale-probe.yml", title: `scale probe ${base} vs ${head}`, status: legs.some(l => l !== "queued") ? "in_progress" : "queued", legs, ...extra });
const planted = (id: number, sha: string): Run => ({ id, wf: "scale-planted.yml", title: `scale planted ${sha}`, status: "queued", legs: ["queued", "queued", "queued", "queued"] });

/**
 * A stateful fake gh: scale-probe.yml and scale-planted.yml runs with per-leg states. A cancel finishes a run as
 * cancelled; a dispatch adds a run (the release's probe of HEAD finishes at once with `logs`); every write is logged in
 * order. `cancelFails` answers 403 to every cancel (a token without actions: write).
 */
async function slotsGh(runs: Run[], opts: { cancelFails?: boolean } = {}) {
  const dir = fileTempDir("probe-first-");
  const state = join(dir, "state.json"), writes = join(dir, "writes"), path = join(dir, "gh");
  await writeFile(state, JSON.stringify({ runs, logs: noise, head: HEAD, ancestors: ANCESTORS, base: BASE, cancelFails: !!opts.cancelFails }));
  await writeFile(writes, "");
  await writeFile(path, `#!/usr/bin/env node
const fs = require("fs"); const a = process.argv.slice(2); const out = x => process.stdout.write(typeof x === "string" ? x : JSON.stringify(x));
const S = JSON.parse(fs.readFileSync(${JSON.stringify(state)}, "utf8")); const save = () => fs.writeFileSync(${JSON.stringify(state)}, JSON.stringify(S));
const log = l => fs.appendFileSync(${JSON.stringify(writes)}, l + "\\n");
const at = id => new Date(Date.UTC(2026, 0, 5, 6) + id * 60_000).toISOString();
const view = r => ({ id: r.id, status: r.status, conclusion: r.conclusion ?? null, display_title: r.title, created_at: at(r.id), head_branch: r.head_branch ?? "main", html_url: "https://github.com/acme/app/actions/runs/" + r.id });
if (a[0] === "workflow" && a[1] === "run") {
  const wf = a[2]; const f = {}; for (let i = 0; i < a.length; i++) if (a[i] === "-f") { const [k, v] = a[i + 1].split("="); f[k] = v; }
  const id = Math.max(...S.runs.map(r => r.id)) + 1; const ref = a[a.indexOf("--ref") + 1];
  const title = wf === "scale-probe.yml" ? "scale probe " + f.base + " vs " + f.head : "scale planted " + f.sha;
  const mine = wf === "scale-probe.yml" && f.head === S.head && f.base === S.base;
  S.runs.push({ id, wf, title, status: mine ? "completed" : "queued", conclusion: mine ? "success" : null, legs: Array(4).fill(mine ? "completed" : "queued"), head_branch: ref });
  save(); log("dispatch " + id + " " + title + " --ref " + ref); process.exit(0);
}
const p = a[a.length - 1];
let m;
if (a.includes("-X") && (m = /actions\\/runs\\/(\\d+)\\/cancel$/.exec(p))) {
  if (S.cancelFails) { process.stderr.write("HTTP 403: Resource not accessible by personal access token"); process.exit(1); }
  const r = S.runs.find(r => r.id === Number(m[1])); r.status = "completed"; r.conclusion = "cancelled"; save(); log("cancel " + r.id); out("{}"); process.exit(0);
}
if (/commits\\?sha=main/.test(p)) out([{ sha: S.head }]);
else if (/check-runs\\?check_name=scale-drift-probe$/.test(p)) out({ check_runs: [] });
else if (/check-runs\\?check_name=scale-drift$/.test(p)) out({ check_runs: [{ status: "completed", conclusion: "failure" }] });
else if (/commits\\/main$/.test(p)) out({ sha: S.head });
else if ((m = /compare\\/(\\w+)\\.\\.\\.(\\w+)$/.exec(p))) out({ status: m[1] === m[2] ? "identical" : m[2] === S.head && S.ancestors.includes(m[1]) ? "ahead" : (m[1] === S.ancestors[0] && m[2] === S.ancestors[1]) ? "ahead" : "diverged" });
else if ((m = /workflows\\/([\\w.-]+)\\/runs/.exec(p))) out({ workflow_runs: S.runs.filter(r => r.wf === m[1]).sort((x, y) => y.id - x.id).map(view) });
else if ((m = /actions\\/runs\\/(\\d+)\\/jobs/.exec(p))) {
  const r = S.runs.find(r => r.id === Number(m[1])); const legs = r.reread && r.readOnce ? r.reread.legs : r.legs;
  out({ jobs: legs.map((st, i) => ({ id: r.id * 10 + i, name: (r.wf === "scale-probe.yml" ? "pair (" : "planted (") + (i + 1) + ")", status: st })) });
}
else if ((m = /actions\\/runs\\/(\\d+)$/.exec(p))) {
  const r = S.runs.find(r => r.id === Number(m[1]));
  if (r.reread) { r.readOnce = true; r.status = r.reread.status; r.legs = r.reread.legs; save(); }
  out(view(r));
}
else if ((m = /actions\\/jobs\\/(\\d+)\\/logs$/.exec(p))) out(S.logs[Number(m[1]) % 10]);
else { process.stderr.write("fake gh: unexpected " + a.join(" ")); process.exit(1); }
`);
  await chmod(path, 0o755);
  const run = (...args: string[]) => spawnSync(process.execPath, ["scripts/scale-probe.mjs", "--release-check", ...args], { encoding: "utf8", timeout: 60_000, env: { ...process.env, GH_TOKEN: "", GITHUB_REPOSITORY: "acme/app", SCALE_PROBE_GH: path, SCALE_PROBE_POLL_MS: "10" } });
  const written = async () => (await readFile(writes, "utf8")).trim().split("\n").filter(Boolean);
  return { run, written };
}

test("a-release-probe-goes-first: unstarted runs ahead are cancelled; covered ones dropped, the rest started again behind it", async () => {
  const g = await slotsGh([
    probe(10, BASE, OLD, ["in_progress", "in_progress", "queued", "queued"]), // a leg runs: never touched
    probe(11, BASE, MID), // main's earlier commit: the release's probe of HEAD covers it
    probe(12, "v0.0.1", MID), // another base: still decides something
    planted(13, OLD), // planted runs share the slots and always decide something
    probe(14, BASE, OFF, undefined, { head_branch: "probe-tools" }), // a commit off main: not covered
    probe(15, "v0.0.2", OLD, undefined, { reread: { status: "in_progress", legs: ["in_progress", "queued", "queued", "queued"] } }), // a leg starts just before the cancel
  ]);
  const r = g.run();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const w = await g.written();
  const cancels = w.filter(l => l.startsWith("cancel ")).map(l => Number(l.split(" ")[1]));
  assert.deepEqual(cancels.sort(), [11, 12, 13, 14], "only runs with no leg started, re-read right before each cancel");
  const dispatches = w.filter(l => l.startsWith("dispatch "));
  assert.match(dispatches[0]!, new RegExp(`^dispatch \\d+ scale probe ${BASE.replace(/\./g, "\\.")} vs ${HEAD} --ref main$`), "the release's probe is started first");
  assert.ok(w.indexOf(dispatches[0]!) > Math.max(...cancels.map(c => w.indexOf(`cancel ${c}`))), "after the queue ahead is cleared");
  assert.deepEqual(dispatches.slice(1).map(l => l.replace(/^dispatch \d+ /, "")), [`scale probe v0.0.1 vs ${MID} --ref main`, `scale planted ${OLD} --ref main`, `scale probe ${BASE} vs ${OFF} --ref probe-tools`], "the rest start again behind it, same inputs and ref, oldest first");
  assert.match(r.stdout, /dropped .*runs\/11 .* covers it/);
  for (const old of [12, 13, 14]) assert.match(r.stdout, new RegExp(`re-queued .*: run ${old} -> \\d+ \\(https://github\\.com/acme/app/actions/runs/\\d+\\)`), `run ${old}'s waiter can follow it`);
  assert.match(r.stdout, /left .*runs\/15 .*a leg has started/);
  assert.doesNotMatch(w.join("\n"), /cancel 10\b|cancel 15\b/, "never a run with a leg started");
  assert.match(r.stdout, /cross-runner level, not a step/);
});

test("a-release-probe-goes-first: a rerun reuses the release's probe, starts no second one and moves nothing behind it", async () => {
  const g = await slotsGh([
    probe(20, BASE, HEAD, ["in_progress", "in_progress", "queued", "queued"]), // the release's, from the first try
    probe(21, "v0.0.1", MID), // re-queued behind it by the first try
  ]);
  const r = g.run("--wait-min", "0.002");
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.match(r.stdout, /reusing the probe .*runs\/20/);
  assert.match(r.stdout, /didn't finish within .*rerunning the release reuses it/);
  assert.deepEqual(await g.written(), [], "no cancel, no dispatch");
});

test("a-release-probe-goes-first: a cancel that fails starts nothing again, and the release still gets its probe", async () => {
  const g = await slotsGh([probe(30, "v0.0.1", MID)], { cancelFails: true });
  const r = g.run();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /left .*runs\/30 .*its cancel failed \(HTTP 403/);
  const w = await g.written();
  assert.equal(w.length, 1, w.join("\n"));
  assert.match(w[0]!, new RegExp(`dispatch \\d+ scale probe .* vs ${HEAD}`));
});

test("a-release-probe-goes-first: a release waits PROBE_WAIT_MIN, and nothing in a workflow may cancel runs", async () => {
  assert.equal(b.PROBE_WAIT_MIN, 60);
  for (const f of ["scale-probe.yml", "scale-planted.yml", "scale-drift-judge.yml"]) {
    assert.doesNotMatch(await readFile(`.github/workflows/${f}`, "utf8"), /actions: write/, `${f}: its token can't cancel a run: only a release's (the releaser's gh) does`);
  }
  // The slots stay as invariant 963 has them: the release's probe goes first in them, it never gets more.
  const wf = await readFile(".github/workflows/scale-probe.yml", "utf8");
  assert.match(wf, /group: follow-up-probe-runner-\$\{\{ contains\(fromJSON\('\[1, 3\]'\), matrix\.n\) && 'a' \|\| 'b' \}\}\n\s+queue: max/);
});
