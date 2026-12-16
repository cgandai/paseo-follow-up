import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { SessionCapabilities } from "../server/session-capabilities";
import { ToolsOffCards } from "../server/tools-off-cards";
import { toolsOffText, type ToolsOffWhy } from "../shared/provider-support";
import { toolsOffCardView, toolsOffKey, toolsOffNotice, type ToolsOffCard } from "../shared/tools-off";
import { tempDir, trackPersistence } from "./support/store-temp-dir";

// tools-off-shows-where-you-look: the first time a session opens without Follow-up's tools, Home shows a notice and that
// agent's chat a card, both naming the provider, the reason and its fix in invariant 911's words; Got it on either
// (Display notices_seen, set_display for an agent) closes both, and the card is never added twice for one agent.

const caps = (over: Partial<{ tools: boolean; mcpServers: boolean }> = {}) => ({ tools: true, disabledTools: [], appendSystemPrompt: true, mcpServers: true, ...over });
const noMcp: ToolsOffWhy = { reasons: ["no-mcp"], sure: true };
const label = (id: string) => id === "pi" ? "Pi" : id === "codex" ? "Codex" : id;

test("Home's notice: the newest provider without the tools, in Settings' words, until Got it closes its key", () => {
  const rows = [
    { provider: "codex", label: "Codex", why: { reasons: ["host"], sure: true } as ToolsOffWhy, key: toolsOffKey("codex", { reasons: ["host"], sure: true }), agentId: "a2", at: 1000 },
    { provider: "pi", label: "Pi", why: noMcp, key: toolsOffKey("pi", noMcp), agentId: "a1", at: 2000 },
  ];
  const n = toolsOffNotice(rows, {})!;
  assert.equal(n.title, "Agents on Pi get none of Follow-up's tools");
  assert.equal(n.detail, toolsOffText(noMcp, "pi", "Pi"));
  assert.equal(n.key, "tools-off:pi:no-mcp");
  // Got it on Pi's: Codex's shows next; both closed: nothing.
  assert.equal(toolsOffNotice(rows, { [n.key]: "2026-12-16" })!.title, "Agents on Codex get none of Follow-up's tools");
  assert.equal(toolsOffNotice(rows, { [rows[0].key]: "x", [rows[1].key]: "x" }), null);
  assert.equal(toolsOffNotice(undefined, {}), null);
});

test("a notices_seen key fits its 60 characters and a new reason is a new key", () => {
  const long = toolsOffKey("a-very-long-custom-provider-id-that-goes-on-and-on-forever", { reasons: ["host", "provider", "no-mcp", "daemon"], sure: false });
  assert.ok(long.length <= 60, long);
  assert.ok(long.endsWith(":host+provider+no-mcp+daemon"));
  assert.notEqual(toolsOffKey("pi", noMcp), toolsOffKey("pi", { reasons: ["host"], sure: true }));
});

test("the chat card says the same and closes with the same key", () => {
  const card: ToolsOffCard = { provider: "pi", label: "Pi", why: noMcp, key: toolsOffKey("pi", noMcp) };
  const view = toolsOffCardView(card, {})!;
  assert.equal(view.title, "This Pi agent has none of Follow-up's tools");
  assert.equal(view.detail, toolsOffNotice([{ ...card, agentId: "a1", at: 1 }], {})!.detail);
  assert.equal(toolsOffCardView(card, { [card.key]: "2026-12-16" }), null);
});

test("agent_settings' toolsOff: each provider whose last session got none, newest first, gone once a session has them", async t => {
  const dir = await tempDir(t, "tools-off-rows-");
  let now = 1000;
  const seen = trackPersistence(dir, new SessionCapabilities(join(dir, "provider-capabilities.json"), () => now));
  seen.record("pi", { agentId: "agent-pi", capabilities: caps({ tools: false, mcpServers: false }) } as never, ["needs_you"], {});
  now = 2000;
  seen.record("codex", { agentId: "agent-codex", capabilities: caps({ tools: false }) } as never, ["needs_you"], { daemon: { tools: { enabled: false } } });
  assert.deepEqual(seen.toolsOff(label).map(r => [r.provider, r.label, r.key, r.agentId]), [
    ["codex", "Codex", "tools-off:codex:host", "agent-codex"],
    ["pi", "Pi", "tools-off:pi:no-mcp", "agent-pi"],
  ]);
  seen.record("codex", { agentId: "agent-codex-2", capabilities: caps() } as never, ["needs_you"], {});
  assert.deepEqual(seen.toolsOff(label).map(r => r.provider), ["pi"]);
  await seen.flush();
});

test("the card goes into the agent's chat once it is loaded, once per agent, never with chat cards off", async t => {
  const dir = await tempDir(t, "tools-off-cards-");
  const file = join(dir, "tools-off-cards.json");
  const appended: string[] = [];
  const loaded = new Set<string>();
  let on = true;
  const deps = { loaded: async (id: string) => loaded.has(id) ? { status: "running" } : null, append: async (id: string) => { appended.push(id); }, enabled: async () => on };
  const cards = trackPersistence(dir, new ToolsOffCards(file, deps));
  const card: ToolsOffCard = { provider: "pi", label: "Pi", why: noMcp, key: toolsOffKey("pi", noMcp) };
  await cards.offer("a1", card);
  assert.deepEqual(appended, [], "not loaded yet: it waits");
  loaded.add("a1");
  await cards.changed();
  assert.deepEqual(appended, ["a1"]);
  // Its session reopens (a resume, a reload): no second card.
  await cards.offer("a1", card);
  assert.deepEqual(appended, ["a1"]);
  // Remembered across a worker restart.
  await cards.flush();
  const again = trackPersistence(dir, new ToolsOffCards(file, deps));
  await again.offer("a1", card);
  assert.deepEqual(appended, ["a1"]);
  // Cards in chats off: nothing appended, and nothing left waiting for later.
  on = false; loaded.add("a2");
  await again.offer("a2", card);
  on = true;
  await again.changed();
  assert.deepEqual(appended, ["a1"]);
  await again.flush();
});
