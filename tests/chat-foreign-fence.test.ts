// #683: another plugin's chat card (an assistant reply whose fenced block a plugin's timeline transformer turns into a
// card) showed in the Chat section as a code box. Follow-up can't run another plugin's renderers, and never parses
// another plugin's fence format; only Paseo's <AgentChat> draws them. Until Follow-up's body draws such a reply through a
// one-message component from Paseo, the full Chat section hands its body to <AgentChat> for an agent whose read replies carry a fenced
// block in a language Follow-up has no meaning for; the peek stays text. All data here is invented.
import test from "node:test";
import assert from "node:assert/strict";
import { createElement as ce } from "react";
import { CODE_LANGS, chatBodyDrawer, hasForeignFence, turnHasForeignFence } from "../shared/foreign-fence";
import { until } from "./support/until";
import { act, colors, create } from "./support/render";

type Node = { type: unknown; props: Record<string, any>; children: unknown[] };
type Rendered = { root: Node & { findAll(f: (n: Node) => boolean): Node[] }; unmount(): void };
const host = await import("./support/native/plugin-client.mjs" as string) as { paseoHost: { set(api: unknown): void }; rpc: { reply: (name: string, input: unknown) => unknown } };
const uiStub = await import("./support/native/plugin-ui.mjs" as string) as { setHostChat(c?: { agentChat?: unknown; timelineMessage?: unknown }): void };
const { resetTurnCache } = await import("../client/turn-view");
const { RecentSteps } = await import("../client/agent-card");
const textOf = (n: unknown): string => typeof n === "string" ? n : n && typeof n === "object" && "children" in n ? ((n as Node).children ?? []).map(textOf).join("") : "";

const CARD_REPLY = "Here is the run.\n\n```sparkline\nweek 3 4 9 2\n```";
const CODE_REPLY = "The fix:\n\n```ts\nexport const retries = 3;\n```";

test("a fence in a code language is Follow-up's; any other language may be another plugin's card", () => {
  assert.equal(hasForeignFence(CARD_REPLY), true);
  assert.equal(hasForeignFence(CODE_REPLY), false);
  assert.equal(hasForeignFence("```\nplain\n```"), false);
  assert.equal(hasForeignFence("~~~Diff\n+a\n~~~"), false, "case and tildes");
  assert.equal(hasForeignFence("Use ``` inline, not a fence."), false);
  assert.equal(hasForeignFence("no fences here"), false);
  for (const lang of ["ts", "python", "bash", "json", "diff", "yaml", "sql"]) assert.ok(CODE_LANGS.has(lang), lang);
  assert.equal(turnHasForeignFence({ rows: [{ kind: "you", text: CARD_REPLY }], empty: false }), false, "only the agent's replies count");
  assert.equal(turnHasForeignFence({ rows: [{ kind: "reply", text: CODE_REPLY }, { kind: "reply", text: CARD_REPLY }], empty: false }), true);
});

test("chatBodyDrawer: Paseo's chat only on a host with AgentChat, for a foreign fence", () => {
  assert.equal(chatBodyDrawer({ hostAgentChat: true, foreignFence: true }), "paseo");
  assert.equal(chatBodyDrawer({ hostAgentChat: false, foreignFence: true }), "ours");
  assert.equal(chatBodyDrawer({ hostAgentChat: true, foreignFence: false }), "ours");
});

const { useInChatSection } = await import("../client/host-chat");
const embedded: { agentId: string; composer: unknown; inSection: boolean }[] = [];
const AgentChatStub = (p: { agentId: string; composer?: unknown; testID?: string }) => { embedded.push({ agentId: p.agentId, composer: p.composer, inSection: useInChatSection() }); return ce("View", { testID: p.testID ?? "agent-chat" }); };

async function renderChat(agentId: string, reply: string, chat: { agentChat?: unknown; timelineMessage?: unknown }) {
  resetTurnCache(); embedded.length = 0; uiStub.setHostChat(chat);
  host.paseoHost.set({ agents: { ref: () => ({ status: "closed", refresh: async () => null, current: () => null }) } });
  host.rpc.reply = name => name === "follow.agent-turn" ? { turn: { rows: [{ kind: "you", text: "Show the week." }, { kind: "reply", text: reply }], empty: false }, at: "2026-03-03T08:58:00Z" } : null;
  let r!: Rendered;
  const orig = console.error; console.error = () => {};
  try {
    await act(() => { r = create(ce(RecentSteps as never, { agentId, name: "Main agent", theme: { colors }, compact: false, steps: 6, place: "home" } as never)); });
    await act(() => until(() => textOf(r.root).includes("Show the week") || embedded.length > 0, "the chat to read", 5_000));
  } finally { console.error = orig; }
  return r;
}

test("the Chat section hands a reply with a foreign fence to Paseo's chat, without its composer", async () => {
  const r = await renderChat("a-card", CARD_REPLY, { agentChat: AgentChatStub });
  assert.ok(embedded.some(e => e.agentId === "a-card"), "AgentChat drew the agent's chat");
  assert.ok(embedded.every(e => e.composer === false), "never with its composer");
  assert.ok(embedded.every(e => e.inSection), "its timeline items know they're in the Chat section");
  // Paseo's chat adds rows Follow-up's body doesn't draw: its agent line (fixed above the list, repeating the card's
  // header) and empty space under the turn footer. The section crops both inside its own box, at the old steady height,
  // so the reply opens in view without making the section taller (#1008's renders and DOM probe).
  const { stepsHeight, PASEO_CHAT_TOP, PASEO_CHAT_TAIL } = await import("../client/agent-card") as unknown as { stepsHeight(r: number, c: boolean): number; PASEO_CHAT_TOP: number; PASEO_CHAT_TAIL: number };
  const box = r.root.findAll(n => !!n.props?.dataSet && "followPaseoChat" in n.props.dataSet)[0];
  const h = stepsHeight(6, false);
  assert.equal(box?.props.style.height, h, "the old steady height");
  assert.equal(box?.props.style.overflow, "hidden", "crops inside its own box");
  const inner = (box as unknown as { findAll(f: (n: Node) => boolean): Node[] }).findAll(n => n !== box && typeof n.props?.style?.marginTop === "number")[0];
  assert.equal(inner?.props.style.marginTop, -PASEO_CHAT_TOP, "the agent line sits above the box");
  assert.equal(inner?.props.style.height, h + PASEO_CHAT_TOP + PASEO_CHAT_TAIL, "the empty tail sits below it");
  assert.ok(PASEO_CHAT_TOP > 0 && PASEO_CHAT_TAIL > 0);
  assert.ok(!textOf(r.root).includes("week 3 4 9 2"), "the fence source is not drawn as a code box");
  r.unmount(); uiStub.setHostChat();
});

test("a code fence or an older Paseo keeps Follow-up's own body", async () => {
  for (const [id, reply, chat] of [
    ["a-code", CODE_REPLY, { agentChat: AgentChatStub }],
    ["a-old", CARD_REPLY, {}],
  ] as const) {
    const r = await renderChat(id, reply, chat);
    assert.equal(embedded.length, 0, `${id}: AgentChat not mounted`);
    assert.ok(textOf(r.root).includes("Show the week"), `${id}: Follow-up's body drew the read`);
    r.unmount();
  }
  uiStub.setHostChat();
});

test("Follow-up's turn-end card draws nothing inside the Chat section's embedded chat", async () => {
  const { contributeBrief } = await import("../client/brief");
  const { InChatSection } = await import("../client/host-chat");
  let Component!: (p: unknown) => unknown;
  contributeBrief({ addTimelineRenderer: (r: { Component: typeof Component }) => { Component = r.Component; return () => {}; } } as never, {} as never);
  let r!: Rendered;
  await act(() => { r = create(ce(InChatSection.Provider, { value: true }, ce(Component as never, { item: { kind: "x" }, theme: { colors }, layout: "desktop" } as never))); });
  assert.equal(r.root.findAll(() => true).filter(n => typeof n.type === "string").length, 0, "nothing drawn");
  r.unmount();
});

test("the crop box can't be scrolled by code: a scrollIntoView inside the chat never shows the cropped tail", async () => {
  const { holdCrop } = await import("../client/host-chat") as unknown as { holdCrop(n: unknown): () => void };
  const listeners: Record<string, () => void> = {};
  const node = { style: { overflow: "hidden" } as Record<string, string>, scrollTop: 0, scrollLeft: 0,
    addEventListener: (k: string, f: () => void) => { listeners[k] = f; }, removeEventListener: (k: string) => { delete listeners[k]; } };
  const stop = holdCrop(node);
  assert.equal(node.style.overflow, "clip", "clip, which no script can scroll");
  node.scrollTop = 52; node.scrollLeft = 4; listeners.scroll?.();
  assert.equal(node.scrollTop, 0, "a browser without clip is put back");
  assert.equal(node.scrollLeft, 0);
  stop(); assert.equal(listeners.scroll, undefined);
  assert.doesNotThrow(() => holdCrop(null)(), "native: no DOM node, nothing to do");
});
