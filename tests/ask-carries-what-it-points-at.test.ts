import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { askQuestion, needsYouQuestions, syncTaskQuestions } from "../server/questions";
import { updateObligation } from "../server/obligations";
import { validateNeedsYou } from "../shared/brief";
import { linksFor, pointsOutside } from "../shared/points-at";
import type { Workspace } from "../shared/model";
import { clock, workspace } from "./fixtures";

/**
 * 2026-12-22, twice in one morning: a question talked about "the card" with no link to it ("you have no reference to
 * that"), and an action said to send a note whose text was only in the chat ("put everything in the needs you item or
 * a custom card or reference / link explicitly to somewhere"). Invariant an-ask-carries-what-it-points-at.
 */
const MAIN = "main-agent";
const card = (id: string, title: string, by = MAIN) => ({ id, title, by, updatedAt: "2026-07-14T00:00:00.000Z", keep: false });
const shown = () => { const w = workspace({ prs: [] }); w.shownCards = [card("other-notes", "Release notes", "helper"), card("menu-layouts", "Menu layouts")]; return w; };
const options = [{ letter: "A", label: "Wide" }, { letter: "B", label: "Narrow" }];
const ask = (w: Workspace, question: string, extra: object = {}) => askQuestion(w, MAIN, { title: "Which menu?", question, options, recommend: "A", ...extra }, "work-around", clock);
const noPr = (ref: string): string => { throw new Error(`no PR ${ref}`); };

const POINTS = [
  "Which layout from the card above?", "Do these renders look right?", "Which of the mockups should ship?", "Is the spacing in the mockup right?",
  "Which layout should ship? (page below)", "Pick a layout. See the picture.", "Is the card I showed you earlier good enough?", "Both screenshots attached: which one?",
  "Send Dana the note (text in chat).", "Send Dana the message I wrote.", "Post the draft above to the team.", "Send it to Dana, the text is in the chat.",
  "Approve the plan described above?", "Reply to Dana with the draft below.", "Use the wording from my last message?", "The diagram is attached. Ship it?",
];
const FAIR = [
  "Should gift cards expire?", "Should a click open the card?", "Should the card show its age above the title?", "Which base image should the build use?",
  "Should errors show in chat or in a toast?", "Should charges above 500 need a review?", "Should the banner sit below the fold?", "Keep the profile picture required?",
  "Should the tests mock the payment API?", "Should the label attached to an issue move with it?", "Should we retake the README screenshots?", "Should the render loop pause when hidden?",
  "Should the chat keep drafts?", "Should messages in chat expire after a week?", "Is anything above the limit refused?", "Should the options below the search box collapse?",
];

test("words that point outside the ask are found, and a fair question isn't", () => {
  assert.deepEqual(POINTS.filter(q => !pointsOutside({ question: q })), [], "missed");
  assert.deepEqual(FAIR.filter(q => pointsOutside({ question: q }, true)).map(q => `${q} -> ${pointsOutside({ question: q }, true)}`), [], "false alarms, with cards shown");
});

test("a question that points at a card without linking it is refused with the exact links to pass; nothing is recorded", () => {
  const w = shown();
  assert.throws(() => ask(w, "Which layout from the card above?"), (e: Error) => {
    assert.match(e.message, /links:\[\{label:"Menu layouts", card:"menu-layouts"\}\]/);
    assert.ok(e.message.indexOf("menu-layouts \"Menu layouts\"") < e.message.indexOf("other-notes \"Release notes\" (another agent's)"), "the asker's own first");
    assert.match(e.message, /links:\[\]/);
    return true;
  });
  assert.equal(w.questions.length, 0);
  assert.deepEqual(ask(w, "Which layout from the card above?", { links: [{ card: "menu-layouts" }] }).question.links, [{ card: "menu-layouts" }]);
});

test("one extra call at most: links:[] says there is nothing to link", () => {
  const w = shown();
  assert.equal(ask(w, "Which layout from the card above?", { links: [] }).outcome, "asked");
});

test("options, consequences and background are read too", () => {
  assert.throws(() => ask(shown(), "Which menu?", { background: "The card above has both." }), /Not asked yet/);
  assert.throws(() => ask(shown(), "Which menu?", { options: [{ letter: "A", label: "Wide", consequence: "As in the render above" }, { letter: "B", label: "Narrow" }] }), /Not asked yet/);
});

test("a question that names the card gets it linked, with no refusal", () => {
  const w = shown();
  assert.deepEqual(ask(w, "Which one, on the Menu layouts card above?").question.links, [{ card: "menu-layouts" }]);
});

test("a question that replaces one keeps the card the old one linked", () => {
  const w = shown();
  const first = ask(w, "Which layout from the card above?", { links: [{ card: "menu-layouts" }] }).question;
  const next = askQuestion(w, MAIN, { title: "Which menu now?", question: "Which of the three from the card above?", options, recommend: "B" }, "work-around", clock, { supersedes: first.id });
  assert.deepEqual(next.question.links, [{ card: "menu-layouts" }]);
});

test("a needs_you decision is held to it, takes a card link, and carries it onto its question", () => {
  const w = shown();
  const decisions = [{ question: "Which layout from the card above?", options: [{ label: "Wide" }, { label: "Narrow" }], recommend: 0 }];
  assert.throws(() => needsYouQuestions(w, MAIN, { kind: "decision", ask: "Pick the layout", decisions }, "work-around", clock, null), /Not asked yet/);
  assert.equal(w.questions.length, 0);
  const call = validateNeedsYou({ ask: "Pick the layout", kind: "decision", decisions, links: [{ label: "Menu layouts", card: "menu-layouts" }] }, noPr);
  const r = needsYouQuestions(w, MAIN, call, "work-around", clock, null);
  assert.deepEqual(w.questions.find(q => q.id === r.createdIds[0])!.links, [{ card: "menu-layouts", label: "Menu layouts" }]);
  const none = shown();
  assert.equal(needsYouQuestions(none, MAIN, validateNeedsYou({ ask: "Pick the layout", kind: "decision", decisions, links: [] }, noPr), "work-around", clock, null).createdIds.length, 1);
});

test("a blocked task's ask is held to it, and its links reach its card and follow it", () => {
  const w = shown();
  const task = { title: "Tell Dana the menu moved", status: "blocked" as const, need: "action" as const, caller: MAIN };
  assert.throws(() => updateObligation(w, { ...task, ask: "Send Dana the note (text in chat)" }), /Not asked yet.*show_card/);
  assert.equal(w.obligations.length, 0);
  const o = updateObligation(w, { ...task, ask: "Send Dana the note (text in chat)", links: [{ card: "other-notes" }] });
  syncTaskQuestions(w, clock);
  assert.deepEqual(w.questions.at(-1)!.links, [{ card: "other-notes" }]);
  // The same ask again (a status write) keeps its links and is never refused; new links replace them on the same card.
  updateObligation(w, { id: o.id, status: "blocked", caller: MAIN });
  updateObligation(w, { id: o.id, status: "blocked", caller: MAIN, links: [{ card: "menu-layouts" }] });
  syncTaskQuestions(w, clock);
  assert.deepEqual(w.questions.map(q => q.links), [[{ card: "menu-layouts" }]]);
});

test("Follow-up's own writes of an ask are never refused", () => {
  const w = shown();
  assert.doesNotThrow(() => updateObligation(w, { title: "Older task", status: "blocked", ask: "Send the note (text in chat)" }));
});

/**
 * The rule against every ask written in the tests and scenes (invented, but in agents' wording): a pointer rule that
 * trips on ordinary asks would cost each agent a call.
 */
test("the asks in our own tests and scenes: no false alarm", t => {
  const root = new URL("..", import.meta.url).pathname;
  const files = ["tests", "scripts/shots", "scripts"].flatMap(d => readdirSync(join(root, d)).filter(f => /\.(ts|mjs)$/.test(f)).map(f => join(root, d, f))).filter(f => !f.endsWith("ask-carries-what-it-points-at.test.ts"));
  const asks = new Set<string>();
  for (const f of files) for (const m of readFileSync(f, "utf8").matchAll(/\b(?:question|ask|background|consequence|context|label): ?(?:"([^"\n]{12,})"|`([^`\n]{12,})`)/g)) asks.add(m[1] ?? m[2]);
  const hits = [...asks].filter(a => pointsOutside({ question: a }, true));
  t.diagnostic(`${hits.length} of ${asks.size} asks point outside themselves: ${JSON.stringify(hits)}`);
  assert.ok(asks.size > 400, `only ${asks.size} asks read`);
  assert.deepEqual(hits.filter(h => !KNOWN.includes(h)), []);
});
/** Asks in scenes that do point at something, each linked there. */
const KNOWN = ["Which sidebar layout should ship? (page below)"];

test("linksFor leaves given links alone and reads nothing into plain words", () => {
  assert.deepEqual(linksFor({ question: "Ship it?" }, undefined, { cards: [], agentId: MAIN }), []);
  assert.deepEqual(linksFor({ question: "The card above?" }, [{ path: "a.png" } as { card?: string }], { cards: [], agentId: MAIN }), [{ path: "a.png" }]);
});
