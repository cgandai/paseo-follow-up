import test from "node:test";
import assert from "node:assert/strict";
import { coverNote, developerAnswer, needsYouQuestions, syncTaskQuestions } from "../server/questions";
import { updateObligation } from "../server/obligations";
import { needsYou } from "../shared/attention";
import { alertCard, joinedAsks } from "../shared/one-ask";
import { validateNeedsYou } from "../shared/brief";
import { isOpen } from "../shared/questions";
import type { Alert } from "../shared/alerts";
import type { Workspace } from "../shared/model";
import { violations } from "../shared/status-invariants";
import { clock, workspace } from "./fixtures";

/**
 * Invariant one-request-one-item. 2026-12-20, the developer: "the agent requested me the same stuff multiple times".
 * An agent connected an outside service for its workspace in three steps (trust, trust again after a scope change,
 * sign in). Each step's blocked task made a Done card; at the sign-in step the connecting plugin's own Needs-you row
 * ("Sign in to …") sat beside that card, so one request was two items and two counts. The agent also filed each step
 * up to three ways (a joined ask refused, questions=[…] refused for an action, then a restated ask). Every name below
 * is invented.
 */
const MAIN = "agent-main";
const OTHER = "agent-other";
const TASK = "Connect Skyhost and set up acme.example (DNS, security settings)";
const SIGN_IN = "Sign in to Skyhost from the card in this chat (link expires in 10 min)";
const empty = () => workspace({ prs: [], obligations: [], mainAgentId: MAIN });
const block = (w: Workspace, ask: string, id?: string) => {
  const o = updateObligation(w, { ...(id ? { id } : { title: TASK }), status: "blocked", need: "action", evidence: "Saved the MCP for this workspace.", ask, caller: MAIN });
  syncTaskQuestions(w, clock);
  return o;
};
const iso = (ms: number) => new Date(ms).toISOString();
const alert = (over: Partial<Alert> = {}): Alert => ({
  source: "example-proxy", key: "sign-in:skyhost", workspaceId: null, agentId: MAIN, title: "Sign in to Skyhost", detail: "Agents get its tools once you sign in.",
  severity: "warning", action: { label: "Sign in", plugin: "example-proxy", rpc: "sign-in-link", input: { id: "row-1" }, opens: "link" },
  since: iso(clock), expiresAt: iso(clock + 15 * 60_000), failed: null, ...over,
});
const cards = (w: Workspace) => w.questions.filter(q => q.via === "task");
const holds = (w: Workspace) => assert.deepEqual(violations(w, clock).filter(v => v.id === "one-request-one-item" || v.id === "another-plugin-s-ask-is-one-needs-you-row"), []);

test("one-request-one-item: a plugin's row about the same agent's blocked ask is that card, one item with the plugin's button", () => {
  const w = empty();
  block(w, SIGN_IN);
  w.alerts = [alert()];
  const items = needsYou(w, clock);
  assert.equal(items.length, 1, `one request, one item: ${items.map(i => i.key).join(", ")}`);
  const [card] = items;
  assert.equal(card.kind, "question");
  assert.ok(card.kind === "question" && card.alert, "the card carries the plugin's button");
  assert.equal(card.kind === "question" && card.alert?.label, "Sign in");
  assert.equal(card.kind === "question" && card.alert?.key, "alert:example-proxy/sign-in:skyhost", "the button presses the plugin's own item");
  holds(w);
});

test("one-request-one-item: when the plugin clears its row, the same card stays (same id), without the button", () => {
  const w = empty();
  block(w, SIGN_IN);
  w.alerts = [alert()];
  const before = needsYou(w, clock).map(i => i.key);
  w.alerts = [];
  const after = needsYou(w, clock);
  assert.deepEqual(after.map(i => i.key), before);
  assert.equal(after[0].kind === "question" && after[0].alert, undefined);
});

test("one-request-one-item: no merge without the same agent and the same target", () => {
  // An unrelated open card from the same agent stays its own item, and so does the plugin's row.
  const w = empty();
  block(w, "Approve the billing export in the vendor portal");
  w.alerts = [alert()];
  assert.deepEqual(needsYou(w, clock).map(i => i.kind).sort(), ["alert", "question"]);
  holds(w);
  // The same words from another agent: two items.
  const x = empty();
  block(x, SIGN_IN);
  x.alerts = [alert({ agentId: OTHER })];
  assert.deepEqual(needsYou(x, clock).map(i => i.kind).sort(), ["alert", "question"]);
  // No agent named: two items.
  const y = empty();
  block(y, SIGN_IN);
  y.alerts = [alert({ agentId: null })];
  assert.deepEqual(needsYou(y, clock).map(i => i.kind).sort(), ["alert", "question"]);
  // A title that names nothing but the action ("Sign in") never matches on the verb alone.
  assert.equal(alertCard(alert({ title: "Sign in" }), cards(y), y.obligations), null);
  // A question the agent asked (not a blocked task's card) stays its own item.
  const z = empty();
  needsYouQuestions(z, MAIN, { kind: "decision", ask: "Pick the Skyhost plan", decisions: [{ question: "Which Skyhost plan should acme.example use?", options: [{ label: "Free" }, { label: "Pro" }], recommend: 0 }] }, "work-around", clock, null);
  z.alerts = [alert()];
  assert.deepEqual(needsYou(z, clock).map(i => i.kind).sort(), ["alert", "question"]);
});

test("one-request-one-item: two open cards that both name the target keep every item (never a guess)", () => {
  const w = empty();
  const a = block(w, SIGN_IN);
  updateObligation(w, { title: "Move acme.example's mail to Skyhost", status: "blocked", need: "action", evidence: "Records ready.", ask: "Turn on Skyhost mail routing for acme.example", caller: MAIN, new: true });
  syncTaskQuestions(w, clock);
  assert.equal(cards(w).filter(isOpen).length, 2, a.id);
  w.alerts = [alert()];
  assert.deepEqual(needsYou(w, clock).map(i => i.kind).sort(), ["alert", "question", "question"]);
});

test("one-request-one-item: a blocked task asked again while its card is open rewords that card (same id), keyed by the task", () => {
  const w = empty();
  const o = block(w, "Trust Skyhost from the card in this chat");
  const [first] = cards(w);
  block(w, "Trust Skyhost again from the new card (its access changed)", o.id);
  const open = cards(w).filter(isOpen);
  assert.equal(open.length, 1);
  assert.equal(open[0].id, first.id, "the same card, not a closed one and a new one");
  assert.equal(open[0].question, "Trust Skyhost again from the new card (its access changed)");
  assert.equal(open[0].askedAt, first.askedAt, "one age per ask: the item keeps its place");
  assert.equal(needsYou(w, clock).length, 1);
  // Another task's ask never rewords it, whatever the words.
  updateObligation(w, { title: "A second service", status: "blocked", need: "action", evidence: "x", ask: "Trust Skyhost again from the new card (its access changed)", caller: MAIN, new: true });
  syncTaskQuestions(w, clock);
  assert.equal(cards(w).filter(q => q.id === first.id && isOpen(q)).length, 1);
  // Once answered, a new ask is a new step: its own card.
  developerAnswer(w, first.id, "A", undefined, "send", clock);
  block(w, SIGN_IN, o.id);
  const next = cards(w).filter(q => q.taskId === o.id && isOpen(q));
  assert.equal(next.length, 1);
  assert.notEqual(next[0].id, first.id);
  holds(w);
});

test("one-request-one-item: the agent's text leads to one call (update_obligation names the card; needs_you points at it)", () => {
  const w = empty();
  const o = block(w, "Trust Skyhost from the card in this chat");
  const [q] = cards(w);
  const note = coverNote(w, o.id);
  assert.ok(note && note.includes(q.id), `update_obligation names the card it made: ${note}`);
  assert.match(note!, /questions=\["Q\d+"\]/);
  // Pointing at an action card with kind action is the path the note gives, so it is accepted.
  assert.deepEqual(validateNeedsYou({ ask: "Trust Skyhost from the card in this chat", kind: "action", questions: [q.id] }, r => r).questions, [q.id]);
  const r = needsYouQuestions(w, MAIN, { kind: "action", ask: "Trust Skyhost from the card in this chat", questions: [q.id] }, "work-around", clock, null);
  assert.deepEqual(r.questionIds, [q.id]);
  // The agent's own next step is not a second ask for the developer.
  assert.deepEqual(joinedAsks("Trust Skyhost from the card in this chat; I'll send the sign-in next"), ["Trust Skyhost from the card in this chat; I'll send the sign-in next"]);
  assert.equal(joinedAsks("Trust Skyhost from the card, then I'll start the sign-in").length, 1);
  assert.equal(joinedAsks("Trust Skyhost from the card; approve the DNS change").length, 2, "two things for the developer are still two asks");
});

test("one-request-one-item: kind action may point only at an action card", () => {
  const w = empty();
  const d = needsYouQuestions(w, MAIN, { kind: "decision", ask: "Pick the Skyhost plan", decisions: [{ question: "Which Skyhost plan should acme.example use?", options: [{ label: "Free" }, { label: "Pro" }], recommend: 0 }] }, "work-around", clock, null);
  assert.throws(() => needsYouQuestions(w, MAIN, { kind: "action", ask: "Pick the plan", questions: [d.questionIds[0]] }, "work-around", clock, null), /kind "decision"/);
});
