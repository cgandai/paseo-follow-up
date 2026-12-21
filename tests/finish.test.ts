import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { archiveAllConfirm, archiveResultLine, finished, FINISHED_WORD, type FinishGit } from "../shared/finish";
import { buildHome } from "../shared/home";
import { needsYou } from "../shared/attention";
import { askExpired, type Brief } from "../shared/brief";
import { FinishGitReader, readFinishGit, statusPaths } from "../server/finish-git";
import { archiveFinished } from "../server/finish-archive";
import type { Batch, Workspace } from "../shared/model";
import { clock, pr, snapshot, workspace } from "./fixtures";

/**
 * Finished workspaces leave (shared/finish.ts). Invariants: finished-is-one-function, finished-fails-closed,
 * every-stay-has-a-reason, squash-merge-is-merged, archive-never-forces, archive-never-wakes.
 */
const iso = (minutes = 0) => new Date(clock + minutes * 60_000).toISOString();
const clean: FinishGit = { at: iso(), state: "clean", changed: 0, unpushed: 0, stash: 0 };
const merged = pr({ key: "example/app#12", number: 12, snapshot: snapshot({ state: "MERGED", headBranch: "feature", mergedAt: iso(-60), closedAt: iso(-60) }) });
const done = (patch: Partial<Workspace> = {}) => workspace({ id: "w-fin", title: "Billing retries", prs: [merged], finishGit: clean, ...patch });
const finishBatch = (): Batch => ({ id: "b-finish", tasks: [{ kind: "completion", key: "completion", target: "workspace", title: "Declare Done", fingerprint: "f" }], state: "pending", createdAt: iso(-5) } as unknown as Batch);
const repairs = (state: Batch["state"]): Batch => ({ id: "b-1", tasks: [{ kind: "ci", key: "ci:example/app#12", target: "example/app#12", title: "Fix CI", fingerprint: "f" }], state, createdAt: iso(-5) } as unknown as Batch);

test("finished-fails-closed / every-stay-has-a-reason: each unmet condition keeps the workspace with its one line", () => {
  assert.deepEqual(finished(done()), { finished: true, stay: null });
  const cases: [Partial<Workspace>, string, string][] = [
    [{ prs: [pr({ key: "example/app#12", number: 12 })] }, "open_pr", "Open PR #12"],
    [{ prs: [pr({ key: "example/app#12", number: 12, snapshot: null })] }, "pr_unknown", "Waiting to read #12"],
    [{ prs: [pr({ key: "example/app#12", number: 12, snapshot: null, error: "HTTP 502" })] }, "pr_unknown", "GitHub didn't answer for #12"],
    [{ runtimeBusy: true }, "running", "Agent is running"],
    [{ mainBusy: "jobs" }, "running", "Agent is running"],
    [{ backgroundBusy: true }, "background", "Background work is running"],
    [{ hold: "Paused by you" }, "held", "Follow-up is paused here"],
    [{ batches: [repairs("pending")] }, "repairs", "Repairs are queued"],
    [{ batches: [repairs("sent")] }, "repairs", "Repairs are with the agent"],
    [{ batches: [{ ...repairs("blocked"), movedOn: undefined }] }, "repairs", "Repairs are with the agent"],
    [{ obligations: [{ id: "t1", title: "After #12 deploys, tell the team", status: "waiting", afterPrs: [] } as never] }, "task", "Task open: After #12 deploys, tell the team"],
    [{ questions: [{ id: "Q3", title: "Which region?", askedAt: iso(), status: "open" } as never] }, "question", "Question Q3 open"],
    [{ finishGit: undefined }, "git_unread", "Checking git status"],
    [{ finishGit: { ...clean, state: "unknown", reason: "git status failed" } }, "git_unknown", "Couldn't read git status"],
    [{ finishGit: { ...clean, state: "dirty", changed: 3 } }, "changed", "3 changed files"],
    [{ finishGit: { ...clean, state: "dirty", unpushed: 2 } }, "unpushed", "2 commits not on the remote"],
    [{ finishGit: { ...clean, state: "dirty", stash: 1 } }, "stash", "1 stash entry"],
  ];
  for (const [patch, kind, line] of cases) {
    const f = finished(done(patch));
    assert.equal(f.finished, false, `${kind} is not finished`);
    assert.deepEqual(f.stay, { kind, line }, kind);
  }
  // The Done check itself is not work: a finished workspace skips Ready to finish.
  assert.equal(finished(done({ batches: [finishBatch()] })).finished, true);
  // git: false checks everything but the git read (the worker's candidate test).
  assert.equal(finished(done({ finishGit: undefined }), { git: false }).finished, true);
});

test("finished-is-one-function: Home's mark, its line and Needs you's Ready to finish all follow finished()", () => {
  const home = (w: Workspace) => buildHome({ rows: [], tracked: [w], paseo: [], now: clock }).byKey.get(`ws:${w.id}`)!;
  const fin = home(done({ batches: [finishBatch()] }));
  assert.equal(fin.group, "quiet"); assert.equal(fin.readyToArchive, true); assert.equal(fin.line, FINISHED_WORD);
  assert.equal(needsYou(done({ batches: [finishBatch()] }), clock).some(i => i.kind === "finish"), false, "a finished workspace never shows Ready to finish");
  // Not finished (git not read yet): Ready to finish stays where it was.
  assert.equal(needsYou(done({ batches: [finishBatch()], finishGit: undefined }), clock).some(i => i.kind === "finish"), true);
  // A declared Done reads the same word.
  const declared = home(done({ completion: { summary: "Shipped retries", declaredAt: iso() }, finishGit: { ...clean, state: "dirty", changed: 1 } }));
  assert.equal(declared.readyToArchive, true); assert.equal(declared.line, `${FINISHED_WORD} · Shipped retries`);
  // An idle row that isn't finished says why it stays.
  const stays = home(done({ finishGit: { ...clean, state: "dirty", changed: 2 } }));
  assert.equal(stays.readyToArchive, false); assert.equal(stays.line, "2 changed files");
  // Over a grid, the mark is exactly finished() || Done.
  const grid: Partial<Workspace>[] = [{}, { finishGit: undefined }, { runtimeReason: "Setting up" }, { obligations: [{ id: "t", title: "x", status: "pending", afterPrs: [] } as never] }, { finishGit: { ...clean, state: "dirty", stash: 2 } }];
  for (const patch of grid) {
    const w = done(patch); const row = home(w);
    if (row.group === "quiet") assert.equal(row.readyToArchive, finished(w).finished || !!w.completion, JSON.stringify(patch));
  }
});

async function git(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "finish-git-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const run = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "Dana", GIT_AUTHOR_EMAIL: "dana@example.com", GIT_COMMITTER_NAME: "Dana", GIT_COMMITTER_EMAIL: "dana@example.com" } });
  const remote = join(root, "remote.git"), work = join(root, "work");
  run(root, "init", "-q", "--bare", "-b", "main", remote);
  run(root, "clone", "-q", remote, work);
  run(work, "checkout", "-q", "-b", "main");
  await writeFile(join(work, ".mcp.json"), "{}\n"); await writeFile(join(work, "a.txt"), "a\n");
  run(work, "add", "."); run(work, "commit", "-q", "-m", "base"); run(work, "push", "-q", "origin", "main");
  run(work, "checkout", "-q", "-b", "feature");
  await writeFile(join(work, "a.txt"), "b\n"); run(work, "commit", "-q", "-am", "work");
  return { work, run };
}

test("squash-merge-is-merged: a branch's commits a merged PR of that branch covers count as pushed; others don't", async t => {
  const { work } = await git(t);
  const late = Date.now() + 60_000, early = Date.now() - 3_600_000;
  const covered = await readFinishGit([work], [{ branch: "feature", mergedAt: late }], Date.now());
  assert.equal(covered.unpushed, 0); assert.equal(covered.state, "clean");
  const before = await readFinishGit([work], [{ branch: "feature", mergedAt: early }], Date.now());
  assert.equal(before.unpushed, 1, "a commit after the merge is not covered");
  const other = await readFinishGit([work], [{ branch: "another", mergedAt: late }], Date.now());
  assert.equal(other.unpushed, 1, "another branch's PR covers nothing here");
});

test("git read: .mcp.json alone is not a change; a branch's own stash counts; a gone folder is unknown", async t => {
  const { work, run } = await git(t);
  const covers = [{ branch: "feature", mergedAt: Date.now() + 60_000 }];
  await writeFile(join(work, ".mcp.json"), "{\"changed\":true}\n");
  const mcp = await readFinishGit([work], covers, Date.now());
  assert.deepEqual({ state: mcp.state, changed: mcp.changed, mcpOnly: mcp.mcpOnly }, { state: "clean", changed: 0, mcpOnly: true });
  await writeFile(join(work, "b.txt"), "new\n");
  assert.equal((await readFinishGit([work], covers, Date.now())).changed, 1);
  run(work, "stash", "push", "-q", "-u", "-m", "keep");
  const stashed = await readFinishGit([work], covers, Date.now());
  assert.equal(stashed.stash, 1); assert.equal(stashed.state, "dirty");
  const gone = await readFinishGit([join(work, "nope")], covers, Date.now());
  assert.equal(gone.state, "unknown");
  assert.equal((await readFinishGit([], covers, Date.now())).state, "unknown");
  assert.deepEqual(statusPaths("R  new.txt\0old.txt\0?? x\0"), [{ path: "new.txt", untracked: false }, { path: "x", untracked: true }]);
});

test("the reader reads only candidates, at most every 10 minutes, and writes only a change", async () => {
  let now = clock; const writes: string[] = []; let reads = 0;
  const ws = [done({ finishGit: undefined }), done({ id: "w-busy", runtimeBusy: true, finishGit: undefined })];
  const reader = new FinishGitReader({ snapshot: async () => ({ workspaces: ws }), cwds: () => [], write: async id => { writes.push(id); }, now: () => now,
    git: async () => { reads++; return ""; } });
  await reader.evaluate();
  assert.deepEqual(writes, ["w-fin"], "the busy workspace isn't read");
  await reader.evaluate();
  assert.deepEqual(writes, ["w-fin"], "not again within 10 minutes");
  now += 10 * 60_000; ws[0] = { ...ws[0], finishGit: { at: iso(), state: "unknown", changed: 0, unpushed: 0, stash: 0, reason: "No folder known for the workspace" } };
  await reader.evaluate();
  assert.deepEqual(writes, ["w-fin"], "the same result isn't written again");
  assert.equal(reads, 0, "no folder: git never runs");
});

test("archive-never-forces / archive-never-wakes: Archive N re-reads, restores .mcp.json, sends Paseo's plain archive and reports", async () => {
  const calls: string[] = [];
  let git: FinishGit = { ...clean, mcpOnly: true };
  const deps = {
    readGit: async () => { calls.push("read"); return git; },
    restoreMcp: async () => { calls.push("restore"); git = clean; return true; },
    archive: async (id: string, ...rest: unknown[]) => { calls.push(`archive:${id}:${rest.length}`); return id === "w-blocked" ? { archivedAt: null, error: "Worktree has uncommitted changes" } : id === "w-left" ? { archivedAt: iso(), directoryLeftBehind: { path: "/tmp/x", reason: "busy" } } : { archivedAt: iso() }; },
  };
  const out = await archiveFinished([done(), done({ id: "w-blocked" }), done({ id: "w-left" }), done({ id: "w-dirty", completion: null })], new Map([["w-fin", "Billing retries"]]), {
    ...deps, readGit: async (w: Workspace) => { calls.push("read"); return w.id === "w-dirty" ? { ...clean, state: "dirty", changed: 2 } : git; } });
  assert.deepEqual(calls.slice(0, 4), ["read", "restore", "read", "archive:w-fin:0"], ".mcp.json restored and re-read before the call; no force argument");
  assert.deepEqual(out.map(o => [o.workspaceId, o.outcome, o.line]), [
    ["w-fin", "archived", null],
    ["w-blocked", "blocked", "Paseo refused: Worktree has uncommitted changes"],
    ["w-left", "archived", "Folder left on disk: busy"],
    ["w-dirty", "skipped", "2 changed files"],
  ]);
  assert.match(archiveResultLine(out), /^Archived 2 workspaces · 1 folder left on disk · 2 stayed: /);
  assert.match(archiveAllConfirm(6), /^Archive 6 finished workspaces\?\n.*No agent is messaged\..*never forced/s);
  // Static: the archive call in the worker passes no force, and the finish code holds no way to message an agent.
  const server = await readFile(join(import.meta.dirname, "..", "index.server.ts"), "utf8");
  assert.match(server, /archive: id => paseo\.workspaces\.archive\(id\) as Promise<ArchiveResult>/);
  for (const f of ["server/finish-git.ts", "server/finish-archive.ts", "shared/finish.ts"]) {
    const code = await readFile(join(import.meta.dirname, "..", f), "utf8");
    assert.doesNotMatch(code, /force:|force=|sendPrompt|send_agent_prompt|agents\.ref|\.send\(/, `${f} neither forces nor messages an agent`);
  }
});

test("pr-linked-asks-expire: an ask naming its workspace's PRs only in words expires with them", () => {
  const brief = { state: "open", source: "agent", kind: "action", questionIds: [], links: [], at: iso(), askedAt: iso(), ask: "Merge PR #12 and #13" } as unknown as Brief;
  const ended = new Map([["example/app#12", clock + 120_000], ["example/app#13", clock + 120_000]]);
  const refs = new Map([[12, "example/app#12"], [13, "example/app#13"]]);
  assert.equal(askExpired(brief, ended, refs), true);
  assert.equal(askExpired(brief, ended), false, "without the workspace's PRs nothing is read from words");
  assert.equal(askExpired({ ...brief, ask: "Merge PR #12 and #99" } as Brief, ended, refs), false, "a number that isn't the workspace's keeps the ask");
  assert.equal(askExpired(brief, new Map([["example/app#12", clock + 120_000]]), refs), false, "an open PR keeps it");
});
