import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { updateObligation } from "../server/obligations";
import * as links from "../shared/task-links";
import { linkPossible, linkTask, linkedUpdate } from "../shared/task-links";
import { workspace, clock } from "./fixtures";

/**
 * Invariant `a-task-s-agent-updates-its-task` (docs/coordination.md). 2026-12-17: agents named on a task couldn't update
 * it, so every status change went through the root agent (12 of its 14 turns in one hour). The task's working agent, or
 * any agent it started (at any depth), may now update that one task's status, evidence, recheck and afterPrs, and
 * nothing else: never create, reassign or waive. Each such write is audited on the task with the caller.
 */
const tracked = () => {
  const w = workspace({ id: "ws-alpha", mainAgentId: "main-alpha", obligations: [] });
  const owned = updateObligation(w, { title: "Ship the export button", status: "working", workingAgentId: "builder-9", now: clock });
  const other = updateObligation(w, { title: "Check the import limits", status: "pending", now: clock });
  return { w, owned, other };
};
const short = (id: string) => id.slice(0, 8);
type Writer = (state: { workspaces: unknown[] }, chain: readonly string[], id: string | undefined) => { workspaceId: string; taskId: string; via: string } | null;
const writerTask = () => (links as unknown as { writerTask?: Writer }).writerTask;

test("a-task-s-agent-updates-its-task: the working agent and its descendants find their task by id; nobody else does", () => {
  const { w, owned, other } = tracked();
  const find = writerTask();
  assert.ok(find, "shared/task-links.ts exports writerTask");
  const state = { workspaces: [w] };
  assert.deepEqual(find(state, ["builder-9"], short(owned.id)), { workspaceId: "ws-alpha", taskId: owned.id, via: "owner" });
  assert.deepEqual(find(state, ["helper-3", "sub-2", "builder-9"], owned.id), { workspaceId: "ws-alpha", taskId: owned.id, via: "owner" }, "a grandchild of the owner");
  assert.equal(find(state, ["builder-9"], short(other.id)), null, "a task it doesn't own");
  assert.equal(find(state, ["stranger-1"], short(owned.id)), null, "an unrelated agent");
  assert.equal(find(state, ["builder-9"], undefined), null, "no id: no task (never a create)");
  // A linked agent (#977) keeps its link through the same lookup.
  linkTask(w, other.id, { id: "child-4", title: null }, new Date(clock).toISOString());
  assert.deepEqual(find(state, ["child-4", "main-alpha"], short(other.id)), { workspaceId: "ws-alpha", taskId: other.id, via: "linked" });
  updateObligation(w, { id: owned.id, status: "done", evidence: "Merged", now: clock });
  assert.equal(find(state, ["builder-9"], short(owned.id)), null, "a finished task takes no more writes");
});

test("a-task-s-agent-updates-its-task: such a write may set status, evidence, recheck and afterPrs only; never create, reassign or waive", () => {
  const { owned } = tracked();
  const match = (id: string) => owned.id.startsWith(id);
  const ok = linkedUpdate({ id: short(owned.id), status: "blocked" as const, evidence: "Waits on review", recheck: "2026-01-05", afterPrs: [] as string[] }, owned, match, "owner");
  assert.equal(ok.id, owned.id);
  assert.equal(ok.workingAgentId, "builder-9", "the owner stays");
  assert.throws(() => linkedUpdate({ id: short(owned.id), status: "waived" as const, evidence: "Not needed" }, owned, match, "owner"), /can't waive/);
  assert.throws(() => linkedUpdate({ id: short(owned.id), status: "working" as const, workingAgentId: "someone-else" }, owned, match, "owner"), /can't reassign/);
  assert.throws(() => linkedUpdate({ id: short(owned.id), status: "working" as const, title: "A new title" }, owned, match, "owner"), /only status, evidence, recheck and afterPrs/);
  assert.throws(() => linkedUpdate({ status: "working" as const, title: "Something new" }, owned, () => false, "owner"), /update_obligation \{id:/);
});

test("a-task-s-agent-updates-its-task: the working agent's session gets update_obligation", () => {
  const { w } = tracked();
  // An agent outside the workspace with no parent, named as a task's working agent.
  assert.equal(linkPossible({ workspaces: [w] }, "builder-9", "ws-elsewhere", null), true);
  assert.equal(linkPossible({ workspaces: [w] }, "helper-3", "ws-elsewhere", ["sub-2", "builder-9"]), true, "a grandchild of the owner");
  assert.equal(linkPossible({ workspaces: [w] }, "stranger-1", "ws-elsewhere", null), false);
});

test("a-task-s-agent-updates-its-task: the worker writes through writerTask, re-checks it inside the write and audits the caller", async () => {
  const source = await readFile(new URL("../index.server.ts", import.meta.url), "utf8");
  const start = source.indexOf("handle(rpc.obligationRpc,");
  const body = source.slice(start, source.indexOf("handle(rpc.", start + 10));
  assert.match(body, /const link = await taskCaller\(agentId, input\.id, paseo\);/);
  assert.match(body, /link \? taskWorkspace\(state, link\)/);
  assert.match(body, /auditTask\(/);
  // The root guard elsewhere is untouched: agent_act still refuses non-root agents.
  assert.match(source, /Follow-up's action tools are for root agents\. Ask your parent agent\./);
});

test("a-task-s-agent-updates-its-task: the audit keeps the caller, how it may write, the status and when", () => {
  const { owned } = tracked();
  const audit = (links as unknown as { auditTask?: (o: typeof owned, e: { agentId: string; via: "owner" | "linked"; at: string }) => void }).auditTask;
  assert.ok(audit, "shared/task-links.ts exports auditTask");
  for (let i = 0; i < 30; i++) audit(owned, { agentId: `helper-${i}`, via: "owner", at: new Date(clock + i).toISOString() });
  assert.equal(owned.audit?.length, links.TASK_AUDIT_MAX, "bounded");
  assert.deepEqual(owned.audit?.at(-1), { agentId: "helper-29", via: "owner", status: "working", at: new Date(clock + 29).toISOString() });
});
