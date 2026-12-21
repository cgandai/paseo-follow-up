// an-open-secret-shows-its-field-wherever-its-agent-asks (invariant 1136). 2026-12-21, the developer: an agent asked for a cookie with
// request_secrets (its row, masked field and Write, showed in the sidebar's Needs you), then ended the turn with a
// needs_you action asking them to paste it. The chat's Needs-you card drew only that action, with no field: "it shows
// like that in the sidebar, it just doesn't show correctly in the chat card. fix it". Root cause: the chat drew the
// agent's brief with its own renderer (BriefCard alone), while the panel and Home draw the Needs you block (the asks
// and every row, secret rows included). The chat now draws the same block, and an action ask that names an open secret
// folds into that secret's row, so the field is the one thing asked.
import test from "node:test";
import assert from "node:assert/strict";
import { QueryClientProvider } from "@tanstack/react-query";
import { testQueryClient } from "./support/query-client";
import { briefSchema } from "../shared/brief";
import { needsYou } from "../shared/attention";
import { needsYouBlock } from "../shared/needs-block";
import { secretRow } from "../shared/secret-requests";
import { clock, workspace } from "./fixtures";
import { act, colors, create, createElement } from "./support/render";
import { until } from "./support/until";

type Node = { type: unknown; props: Record<string, any> };
const { contributeBrief } = await import("../client/brief");
const { rpc, rpcCalls } = await import("./support/native/plugin-client.mjs" as string) as { rpc: { reply: (name: string, input: unknown) => unknown }; rpcCalls: { name: string }[] };

const at = new Date(clock).toISOString();
const later = "2099-01-01T00:00:00.000Z"; // live on the render's real clock too
const request = { id: "req7k2m9", workspaceId: "workspace", agentId: "main-agent", askedBy: "main" as const, agentTitle: null, name: "STRIPE_SECRET_KEY", kind: "text" as const,
  label: null, why: "Run the payment tests against test mode", askedAt: at, state: "open" as const, settledAt: null, path: null, reason: null };
const row = secretRow(request, { host: "dev-box", root: "~/.paseo/secrets" });
const alert = { ...row, source: "follow-up", detail: row.detail, since: at, expiresAt: later, failed: null };
const helperRow = secretRow({ ...request, id: "req3h8q1", agentId: "docs-helper", askedBy: "contributor", agentTitle: "Docs helper", name: "DOCS_TOKEN" }, { host: "dev-box", root: "~/.paseo/secrets" });
const w = workspace({ prs: [], alerts: [alert, { ...helperRow, source: "follow-up", since: at, expiresAt: later, failed: null }] } as never);
const action = briefSchema.parse({ id: "brief:s1", source: "agent", kind: "action", ask: "Paste STRIPE_SECRET_KEY in its secret so I can run the payment tests", at, workspaceId: w.id, questionIds: [], decisions: [], context: "Test mode only." });
const other = briefSchema.parse({ id: "brief:s2", source: "agent", kind: "action", ask: "Log in to the staging dashboard", at, workspaceId: w.id, questionIds: [], decisions: [] });

async function chat(brief: typeof action, agentId = "main-agent", block = true) {
  const reads = rpcCalls.filter(c => c.name === "follow.inbox-brief").length;
  rpc.reply = name => name === "follow.inbox-brief" ? { brief } : null;
  let Component!: (p: unknown) => unknown;
  contributeBrief({ addTimelineRenderer: (r: { Component: typeof Component }) => { Component = r.Component; return () => {}; } } as never,
    { signOff() {}, openNext() {}, openAgent() {}, openPanel() {}, workspace: () => w } as never);
  let r!: { root: { findAll(f: (n: Node) => boolean): Node[] }; unmount(): void };
  const orig = console.error; console.error = () => {};
  try { await act(async () => { r = create(createElement(QueryClientProvider, { client: testQueryClient({ defaultOptions: { queries: { retry: false } } }) }, createElement(Component as never, { item: { data: brief }, theme: { colors }, layout: { compact: false }, agentId } as never))); }); }
  finally { console.error = orig; }
  const fields = () => r.root.findAll(n => typeof n.type === "string" && typeof n.props.onChangeText === "function" && n.props.secureTextEntry === true);
  // An open ask draws the block once its live brief lands (the read the card makes): wait for that, never a fixed time.
  if (brief.state === "open" && block) await until(async () => { await act(async () => {}); return fields().length > 0; }, "the chat's Needs you block");
  // A card that stays small: wait for its live read to answer, then let it draw what it decides.
  else if (brief.state === "open") { await until(() => rpcCalls.filter(c => c.name === "follow.inbox-brief").length > reads, "the live brief read"); await act(async () => {}); await act(async () => {}); }
  const masked = r.root.findAll(n => typeof n.type === "string" && typeof n.props.onChangeText === "function" && n.props.secureTextEntry === true).map(n => String(n.props.accessibilityLabel ?? n.props.placeholder));
  const write = r.root.findAll(n => typeof n.props.onPress === "function" && /Write/.test(String(n.props.accessibilityLabel ?? "")));
  const text = JSON.stringify(r.root.findAll(n => typeof n.type === "string").map(n => n.props.children).filter(c => typeof c === "string"));
  return { masked, write, text, done: () => act(() => r.unmount()) };
}

test("the chat's Needs-you card draws the agent's open secret with its masked field and Write", async () => {
  const c = await chat(other);
  try {
    assert.ok(c.masked.length > 0, "the secret's masked field is in the chat card");
    assert.ok(c.write.length > 0, "its Write button too");
  } finally { await c.done(); }
});

test("an action ask that names an open secret is that secret's row: one item, the field, no second card", async () => {
  const mine = { ...action, agentId: "main-agent" };
  const block = needsYouBlock(needsYou(w, clock), mine, w.questions);
  assert.deepEqual(block.cards, [], "no brief card beside the secret row");
  assert.equal(block.count, 2, "the two secret rows, no third item");
  assert.equal(block.foldedInto, "alert:follow-up/secret:req7k2m9");
  // An ask that names no open secret keeps its own card beside the row.
  assert.deepEqual(needsYouBlock(needsYou(w, clock), { ...other, agentId: "main-agent" }, w.questions).cards, [{ kind: "brief" }]);
  // Only into the asking agent's own row: a contributor's ask naming the main agent's secret keeps its own card.
  assert.deepEqual(needsYouBlock(needsYou(w, clock), { ...action, agentId: "docs-helper" }, w.questions).cards, [{ kind: "brief" }]);
  // Only an action: a decision about the key is still the agent's own question.
  assert.deepEqual(needsYouBlock(needsYou(w, clock), { ...mine, kind: "decision" }, w.questions).cards, [{ kind: "brief" }]);
  const c = await chat(action);
  try {
    assert.ok(c.masked.length > 0, "the field is drawn");
    assert.ok(!c.text.includes("Paste STRIPE_SECRET_KEY in its secret"), "the restated ask is not a second card");
  } finally { await c.done(); }
});

test("a past brief keeps its own small card: the block draws only for the agent's open ask", async () => {
  const c = await chat({ ...other, state: "answered", outcome: "Done" } as never);
  try { assert.equal(c.masked.length, 0, "an answered card in the history draws no live rows"); }
  finally { await c.done(); }
});

test("a done brief is no ask: the chat keeps its quiet card, never a Needs-you block around it", async () => {
  const done = briefSchema.parse({ id: "brief:d1", source: "agent", kind: "done", ask: "Nothing needed. The checkout tests pass.", at, workspaceId: w.id, questionIds: [], decisions: [] });
  const c = await chat(done, "main-agent", false);
  try { assert.equal(c.masked.length, 0, "no Needs-you block, so no rows, around a done brief"); }
  finally { await c.done(); }
});

test("a contributor's chat shows only its own Needs-you items", async () => {
  const c = await chat({ ...other, id: "brief:c1" }, "docs-helper");
  try { assert.deepEqual(c.masked, ["DOCS_TOKEN"], "its own secret's field, never the main agent's"); }
  finally { await c.done(); }
});

test("request_secrets tells the agent what to end its turn with, and that ask folds into the row", async () => {
  const { askReply } = await import("../server/secret-requests");
  const reply = askReply(["STRIPE_SECRET_KEY"], [], []);
  const said = /needs_you kind=action ask="([^"]+)"/.exec(reply);
  assert.ok(said, `the reply says what to pass to needs_you: ${reply}`);
  const block = needsYouBlock(needsYou(w, clock), { questionIds: [], kind: "action", ask: said[1], agentId: "main-agent" }, w.questions);
  assert.equal(block.foldedInto, "alert:follow-up/secret:req7k2m9", "the instructed ask is the secret's row, not a second card");
  const { readFileSync } = await import("node:fs");
  assert.match(readFileSync(new URL("../server/mcp.mjs", import.meta.url), "utf8"), /that row is the ask, never restate it/, "request_secrets' description says so too");
});
