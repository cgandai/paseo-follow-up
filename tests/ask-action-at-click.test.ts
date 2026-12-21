import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bundleStores, fakeHost, settle } from "./client-stores";

// an-ask-action-shows-at-the-click (2026-12-21, the developer: "When clicking on "Done" in the slack card just now, it
// took some seconds for the card to disappear in needs you, make this optimistic too" / "I want follow-up to feel
// snappy, not stuck"). Every action on a Needs-you ask writes the shared overlay the surfaces read (the inbox store's
// holds for an agent's ask, client/pending-answers.ts for a question, client/pending-removals.ts for an item) before
// its request, in the same call as the click, and a failed request takes it back. Harness, before: Done on an agent's
// Action card left Needs you 13.4 s after the click (the toast's Undo window, the send, then the next read).
// Fictional: one agent on acme's checkout asks the developer to post a note.
const at = "2026-12-21T10:00:00.000Z";
const brief = { id: "brief:t1", turnId: "t1", seq: 1, at, state: "open", source: "agent", kind: "action", ask: "Post the release note in the team channel", slim: false, flagged: true,
  sourceLine: null, context: null, mono: null, facts: [], links: [], moves: [{ kind: "done", label: "Done", prKey: null, url: null, agentId: null }], also: null, decisions: [], questionIds: [], outcome: null, outcomeAt: null };
const asking = { agentId: "a1", workspaceId: "w1", title: "Release note", workspaceTitle: "Release note", multiRoot: false, status: "idle", delegatedFrom: null, resumesAt: null,
  needs: { reasons: [{ kind: "action", dedupeKey: "action:1", text: brief.ask, at }], since: at }, snooze: null, signedOffAt: null, undoable: false, muteTurn: false, seq: 1, brief };
const list = (rows: unknown[], etag: string) => ({ etag, enabled: true, rows, unsorted: null, firstRun: false, batchUndo: null, signOffs: 0, error: null, overseer: null });
type Inbox = { rows(): { agentId: string; needs: unknown }[]; dismiss(agentId: string, undo?: boolean): Promise<unknown>; holdAnswered(agentId: string): () => void; refresh(): void; stop(): void };

async function withInbox(run: (inbox: Inbox, answers: Record<string, unknown>, tick: (ms: number) => Promise<void>) => Promise<void>) {
  const stores = await bundleStores();
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.parse("2026-12-21T10:01:00Z") });
  const answers: Record<string, unknown> = { "follow.inbox-list": list([asking], "e1") };
  const inbox = stores.createInboxStore(fakeHost(false, answers).client as never) as unknown as Inbox;
  const tick = async (ms: number) => { for (let t = 0; t < ms; t += 250) { mock.timers.tick(250); await settle(); } };
  try { await tick(1_000); await run(inbox, answers, tick); } finally { inbox.stop(); mock.timers.reset(); }
}
const flagged = (inbox: Inbox) => !!inbox.rows().find(r => r.agentId === "a1")?.needs;

test("Done on an agent's Action card: the row leaves Needs you in the click's own call; Undo or a failure brings it back", { timeout: 60_000 }, async () => {
  await withInbox(async (inbox, _answers, tick) => {
    assert.ok(flagged(inbox), "the fixture's agent asks");
    const release = inbox.holdAnswered("a1");
    assert.ok(!flagged(inbox), "gone at once, with no request out and no read");
    await tick(500);
    assert.ok(!flagged(inbox), "a read that still has the ask open doesn't bring it back while the Done is pending");
    release();
    assert.ok(flagged(inbox), "Undo (or a failed send) puts it back at once");
  });
});

test("a refused dismiss puts the row back as it was", { timeout: 60_000 }, async () => {
  await withInbox(async (inbox, answers) => {
    let refuse!: (e: Error) => void;
    answers["follow.dismiss"] = new Promise((_res, rej) => { refuse = rej; });
    const out = inbox.dismiss("a1").catch(() => "refused");
    assert.ok(!flagged(inbox), "gone on the click");
    refuse(new Error("Follow-up is restarting."));
    assert.equal(await out, "refused");
    assert.ok(flagged(inbox), "back, with the toast saying why");
  });
});

test("every ask action writes its overlay before its request", () => {
  const brief = readFileSync(new URL("../client/brief.tsx", import.meta.url), "utf8");
  // Done with no card behind it holds the row before the Undo window opens (runUndoable), and lets go on Undo or failure.
  const done = /const markDone = \(\) => \{([\s\S]*?)\n  \};/.exec(brief)?.[1] ?? "";
  assert.ok(done.indexOf("deps.holdAnswered?.(agentId)") >= 0 && done.indexOf("deps.holdAnswered?.(agentId)") < done.indexOf("runUndoable("), "Done holds the row before anything is sent");
  assert.match(done, /const undone = \(\) => \{[^\n]*release\?\.\(\);/);
  // A brief-only answer and the Reply hold the row before their request (answering-is-optimistic).
  for (const block of [/const answer = async \(list[\s\S]*?\n  \};/, /const sendReply = \(\) => \{[\s\S]*?\n  \};/]) {
    const body = block.exec(brief)?.[0] ?? "";
    assert.ok(body.indexOf("holdAnswered") >= 0 && body.indexOf("holdAnswered") < body.indexOf("await act("), `${body.slice(0, 40)} holds before its request`);
  }
  // A question's answer goes in flight before its request.
  const questions = readFileSync(new URL("../client/questions.tsx", import.meta.url), "utf8");
  assert.match(questions, /setPendingAnswer\(w\.id, q\.id/);
  // Not needed on a task: its open asks leave on the click, come back on a refusal.
  const tasks = readFileSync(new URL("../client/tasks.tsx", import.meta.url), "utf8");
  assert.match(tasks, /run: \(\) => \{ for \(const k of asks\) hideNow\(w\.id, k\); return rpc\(/);
  assert.match(tasks, /onError: \(\) => \{ for \(const k of asks\) dropRemoval\(w\.id, k\);/);
  // The x on an agent's ask: patched before follow.dismiss, put back if refused.
  const inbox = readFileSync(new URL("../client/inbox-store.ts", import.meta.url), "utf8");
  assert.match(inbox, /if \(!undo && row && dismissedFrom\.get\(agentId\) === row\) \{ dismissedFrom\.delete\(agentId\); patch\(\[agentId\], \(\) => row\); \}/);
});
