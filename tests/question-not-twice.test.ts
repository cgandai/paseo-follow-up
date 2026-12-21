// Invariant 1160 (a-question-never-repeats-its-title). 2026-12-21, from the Assistant's renders: a needs_you decision
// whose question is short got the question itself as its title (needsYouQuestions: title = clip(question)), so every
// card drew it twice, the title and then the same words as its body. One renderer draws every surface's body
// (QuestionBody, through questionText): the body leaves out words its title already says. Every string here is invented.
import test from "node:test";
import assert from "node:assert/strict";
import { QueryClientProvider } from "@tanstack/react-query";
import { testQueryClient } from "./support/query-client";
import { questionSchema, questionText, repeatsTitle, QUESTION_ASK_TITLE_MAX, type Question } from "../shared/questions";
import { needsYouQuestions } from "../server/questions";
import { clock, workspace } from "./fixtures";
import { act, create, createElement, theme } from "./support/render";
import { until } from "./support/until";

type Node = { type: unknown; props: Record<string, any>; children?: unknown[] };
const { QuestionBody } = await import("../client/questions");

const SHORT = "Ship acme-billing's retry change today or wait for Monday?";
const LONG = `${"Ship acme-billing's retry change today, behind its flag, with two people on call this weekend, ".repeat(3)}or wait?`;

function made(question: string): Question {
  const w = workspace({ questions: [] });
  needsYouQuestions(w, w.mainAgentId!, { kind: "decision", ask: question, decisions: [{ question, options: [{ label: "Today" }, { label: "Monday" }], recommend: 0 }] }, "work-around", clock, null);
  return w.questions[0]!;
}

async function words(q: Question, props: Record<string, unknown> = {}): Promise<string> {
  const w = workspace({ questions: [q] });
  let r!: { root: { findAll(f: (n: Node) => boolean): Node[] }; unmount(): void };
  const orig = console.error; console.error = () => {};
  try { await act(async () => { r = create(createElement(QueryClientProvider, { client: testQueryClient({ defaultOptions: { queries: { retry: false } } }) }, createElement(QuestionBody, { workspace: w, question: q, theme, now: clock, compact: false, ...props }))); });
    await until(() => r.root.findAll(n => typeof n.type === "string" && (n.children ?? []).includes("Today")).length > 0, "the card's options drawn"); }
  finally { console.error = orig; }
  const text = r.root.findAll(n => typeof n.type === "string").flatMap(n => (n.children ?? []).filter(x => typeof x === "string")).join("\n");
  act(() => r.unmount());
  return text;
}

test("1160: a needs_you decision's short question is its title, and the body doesn't say it again", async () => {
  const q = made(SHORT);
  assert.equal(q.title, SHORT, "the root cause: the title is the question");
  assert.equal(questionText(q.question, [], repeatsTitle(q.question, q.title)).text, "", "the shared body text leaves it out");
  assert.ok(!(await words(q)).includes(SHORT), "the card under its title draws it once (the host's title)");
});

test("1160: a host that draws no title keeps the question as the body", async () => {
  const q = made(SHORT);
  assert.ok((await words(q, { titled: false })).includes(SHORT), "the card under a shown card has no title of its own");
});

test("1160: a long question, cut for its title, still reads whole in the body", async () => {
  const q = made(LONG);
  assert.ok(q.title.length <= QUESTION_ASK_TITLE_MAX + 1 && q.title !== q.question);
  assert.equal(questionText(q.question, [], repeatsTitle(q.question, q.title)).text, q.question);
  assert.ok((await words(q)).includes(LONG.slice(0, 60)));
});

test("1160: a question that says more than its title keeps every word", () => {
  const q = questionSchema.parse({ id: "Q2", title: "Which cache?", question: "Which cache should the importer use?", askedBy: "main-agent", askedAt: new Date(clock).toISOString(), mode: "stop", options: [{ letter: "A", label: "In memory" }] });
  assert.equal(questionText(q.question, [], repeatsTitle(q.question, q.title)).text, q.question);
  assert.ok(repeatsTitle("Which cache?", "which cache"), "case and a closing mark don't make it different");
  assert.ok(repeatsTitle("Ship  it\u2026", "ship it"), "nor spacing or a closing ellipsis");
});

test("1160: the pill draws a title that is the whole question unclamped, so a long one's end stays on screen", async () => {
  const { QuestionStepper } = await import("../client/questions");
  const q = made(SHORT);
  const w = workspace({ questions: [q] });
  let r!: { root: { findAll(f: (n: Node) => boolean): Node[] }; unmount(): void };
  const orig = console.error; console.error = () => {};
  try { await act(async () => { r = create(createElement(QueryClientProvider, { client: testQueryClient({ defaultOptions: { queries: { retry: false } } }) }, createElement(QuestionStepper, { workspace: w as never, theme, compact: false }))); });
    await until(() => r.root.findAll(n => typeof n.type === "string" && (n.children ?? []).includes("Today")).length > 0, "the pill's options drawn"); }
  finally { console.error = orig; }
  const clamps = r.root.findAll(n => typeof n.type === "string" && n.props.accessibilityRole === "header").map(h => h.props.numberOfLines);
  act(() => r.unmount());
  assert.ok(clamps.length > 0, "the pill draws its title");
  assert.ok(clamps.every(n => !n), "no clamp on a title the body leaves out");
});

test("1160: the status invariant judges a repeat on its own rule, not on repeatsTitle", async () => {
  const { INVARIANTS } = await import("../shared/status-invariants");
  const inv = INVARIANTS.find(i => i.id === "a-question-never-repeats-its-title")!;
  const ok = made(SHORT);
  assert.equal(inv.check(workspace({ questions: [ok] }) as never, clock), null);
  // A title in other case and spacing is still the same words: the expectation doesn't come from the helper under test.
  const shouty = { ...ok, title: `  ${SHORT.toUpperCase()}  ` };
  assert.equal(inv.check(workspace({ questions: [shouty] }) as never, clock), null);
});
