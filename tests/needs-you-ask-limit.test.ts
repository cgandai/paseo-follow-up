import test from "node:test";
import assert from "node:assert/strict";
import { checkArgs, tools, type ToolTuple } from "../server/mcp.mjs";
import { validateNeedsYou } from "../shared/brief";
import { needsYouInstruction } from "../shared/agent-text.mjs";

// needs-you-done-ask-is-cut (docs/needs-you.md): a kind=done ask longer than 120 characters is cut on the server, never
// refused. Measured 2026-12-16 (Q235 remeasure): in 2 of 3 Sonnet runs the first needs_you call was a done ask of
// 140-160 characters ("Nothing needed. <what you finished>"), refused by the schema's maxLength with the whole input
// schema (~1.8k chars), then retried: about 6k weighted tokens per session. A done item asks nothing of the developer,
// so cutting it loses nothing that matters; the other kinds keep a short 120-character refusal. Fictional data only.

const needsYou = tools.find((t: ToolTuple) => t[0] === "needs_you") as ToolTuple;
const resolvePr = (ref: string) => ref;
const longDone = "Nothing needed. Added coupon stacking rules to checkout, covered sale items and expired codes with tests, and updated the pricing docs for acme.";

test("a done ask over 120 characters passes the tool's schema (no refusal with the schema dump)", () => {
  assert.ok(longDone.length > 120 && longDone.length < 200);
  assert.doesNotThrow(() => checkArgs(needsYou, { ask: longDone, kind: "done" }));
});

test("the server cuts a long done ask to 120 characters at a word, marked as cut", () => {
  const call = validateNeedsYou({ ask: longDone, kind: "done" }, resolvePr);
  assert.ok(call.ask.length <= 120, `${call.ask.length} chars`);
  assert.ok(call.ask.endsWith("…"), call.ask);
  assert.ok(longDone.startsWith(call.ask.slice(0, -1).trimEnd()), "a prefix of what the agent wrote");
  assert.equal(validateNeedsYou({ ask: "Nothing needed. Coupons stack now.", kind: "done" }, resolvePr).ask, "Nothing needed. Coupons stack now.", "a short one is untouched");
});

test("any other kind over 120 characters gets one short refusal", () => {
  const ask = "Decide whether coupons should stack with sale prices across every acme storefront, including the outlet and the wholesale portal.";
  assert.ok(ask.length > 120);
  assert.throws(() => validateNeedsYou({ ask, kind: "decision" }, resolvePr), (e: Error) => /at most 120 characters/.test(e.message) && e.message.length < 200);
  assert.throws(() => validateNeedsYou({ ask, kind: "action" }, resolvePr), /at most 120 characters/);
});

test("the session text bounds what the done ask says", () => {
  assert.match(needsYouInstruction, /<what you finished, in a few words>/);
});
