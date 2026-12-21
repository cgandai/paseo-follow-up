import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { probe } from "../scripts/snappy/probe.mjs";
import { restoreWorkspaces, snapshotWorkspaces } from "../scripts/snappy/keep.mjs";
import { delayPrelude, ghEntered, ghLeft, slowGh } from "../scripts/snappy/gh-delay.mjs";
import steps from "../scripts/snappy/steps.mjs";

// The click-timing audit's own tools (docs/testing.md "Click timing"; 2026-12-21 review of #1152).

test("snappy probe: a final state that never shows is an error on the result, not a missing check", async () => {
  const page = { exposeBinding: async () => {}, on: () => {}, addInitScript: async () => {}, evaluate: async () => {}, waitForTimeout: async () => {} };
  const measure = await probe(page);
  const failed = await measure("never shows", async () => {}, { done: async () => { throw new Error("Timeout 5ms exceeded.\nmore"); }, cap: 5 });
  assert.equal(failed.done, null);
  assert.equal(failed.doneError, "Timeout 5ms exceeded.", "the wait's error is kept");
  const unchecked = await measure("no check", async () => {});
  assert.equal(unchecked.doneError, undefined, "a step with no final state carries no error");
});

test("snappy slow GitHub: a step waits for a gh call to enter the delay and for the tick to leave it", async t => {
  const dir = await mkdtemp(join(tmpdir(), "snappy-gh-")); t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "gh-fixture.json"); await writeFile(file, "{}");
  const script = join(dir, "gh.cjs"); await writeFile(script, `${delayPrelude(file)}\nprocess.exit(0);\n`);
  await slowGh(file, 400);
  const child = spawn(process.execPath, [script], { stdio: "ignore" });
  const exited = new Promise(r => child.on("exit", r));
  await ghEntered(file, 10_000);
  let left = false; const leaving = ghLeft(file, { quiet: 50, cap: 10_000 }).then(() => { left = true; });
  assert.equal(left, false, "still inside while the call waits");
  await exited; await leaving;
  assert.equal(left, true, "left once the call is done");
});

test("snappy keep: what a surface's steps changed is put back before the next pass", async () => {
  const ws: Record<string, { title: string; enable_tracking: boolean; enable_auto_sends: boolean }> = { "w-email": { title: "Onboarding email", enable_tracking: true, enable_auto_sends: true } };
  const calls: string[] = [];
  const call = async (name: string, input: { workspaceId?: string; title?: string; enable_auto_sends?: boolean; workspace?: { workspaceId: string; follow: boolean } }) => {
    if (name === "follow.get") return { workspace: { ...ws[input.workspaceId!] } };
    calls.push(name);
    if (name === "follow.set-follow-settings") ws[input.workspace!.workspaceId]!.enable_tracking = input.workspace!.follow;
    if (name === "follow.rename-workspace") ws[input.workspaceId!]!.title = input.title!;
    if (name === "follow.control") ws[input.workspaceId!]!.enable_auto_sends = input.enable_auto_sends!;
    return {};
  };
  const seeded = { workspaces: [{ key: "email", workspaceId: "w-email" }] };
  const snap = await snapshotWorkspaces(call, seeded, ["email"]);
  Object.assign(ws["w-email"]!, { title: "Welcome email flow", enable_tracking: false, enable_auto_sends: false });
  assert.deepEqual(await restoreWorkspaces(call, snap, ["email"]), ["email: followed", "email: title", "email: Auto-send"]);
  assert.deepEqual(ws["w-email"], { title: "Onboarding email", enable_tracking: true, enable_auto_sends: true });
  calls.length = 0;
  assert.deepEqual(await restoreWorkspaces(call, snap, ["email"]), [], "nothing changed, nothing written");
  assert.deepEqual(calls, []);
});

test("snappy steps: a surface whose steps change the server puts it back or says why it runs once", () => {
  const changes = /Stop following|Rename|Auto-send|Auto-merge|Mark important|Pin to top/;
  for (const s of steps as { surface: string; keep?: string[]; once?: string; steps: [string][] }[]) {
    if (!s.steps.some(([label]) => changes.test(label))) continue;
    assert.ok(s.keep?.length || s.once, `${s.surface}: list the workspaces its steps change in keep, or say in once why it can't be put back`);
  }
});

test("snappy steps: a slow-GitHub step waits on the fake gh's marks, never a fixed sleep", async () => {
  const source = await (await import("node:fs/promises")).readFile(new URL("../scripts/snappy/steps.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(source, /new Promise\(\s*r\s*=>\s*setTimeout\(\s*r\s*,\s*\d+\s*\)\s*\)/, "a sleep does not establish that the tick reached GitHub");
  assert.match(source, /await ghEntered\(/, "slowTick waits for a gh call to enter the delay");
});
