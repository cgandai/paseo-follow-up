// Invariant 870 (`the-waiting-line-holds-its-place`): when the workspace tracking a PR waits on the developer, the PR
// pane's head holds the waiting line's place from the first frame. Home knows it before the PR's own read, so the
// head skeleton draws the slot with the real row's flex and nothing moves when the PR's text lands. 12-15: with no
// slot, that line wrapped into the head as the PR's text landed and moved the pane by 0.145 (CLS).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { act, create, createElement, theme, type TestNode } from "./support/render";
import { waitingForPr } from "../shared/home";

const flat = (style: unknown): Record<string, unknown> => Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : (style ?? {}) as Record<string, unknown>;

test("Home says whether a workspace tracking the PR waits on the developer, by the PR's key", () => {
  const item = (pr: string | null, workspaceId: string | null = "ws-1") => ({ key: `ws:${workspaceId}`, workspaceId, pr: pr ? { url: pr } : null });
  const model = { groups: [{ id: "needs", items: [item("https://github.com/acme/orchard/pull/52")] }, { id: "quiet", items: [item("https://github.com/acme/orchard/pull/53")] }] } as never;
  assert.equal(waitingForPr(model, "acme/orchard#52"), true);
  assert.equal(waitingForPr(model, "acme/orchard#53"), false, "a quiet workspace doesn't wait");
  assert.equal(waitingForPr(model, "acme/orchard#54"), false);
});

test("the head skeleton holds the waiting line's slot with the real actions row's flex", async () => {
  const { PaneHeadSkeleton } = await import("../client/prs-skeleton");
  let r!: ReturnType<typeof create>;
  await act(() => { r = create(createElement(PaneHeadSkeleton, { theme, compact: false, title: true, actions: true, waiting: true })); });
  const slot = r.root.findAll((n: TestNode) => n.props?.testID === "follow-up-pr-waiting-slot" && typeof n.type === "string");
  assert.equal(slot.length, 1, "the waiting line's slot is drawn before the read");
  const s = flat(slot[0]!.props.style);
  // ActionsRow's waiting group: grows, a 260 px basis, so a narrow pane wraps it to its own line as the real row does.
  assert.equal(s.flexGrow, 1); assert.equal(s.flexBasis, 260); assert.equal(s.minHeight, 32);
  let up: TestNode | null = slot[0]!.parent;
  while (up && !(typeof up.type === "string" && flat(up.props.style).flexDirection === "row")) up = up.parent;
  assert.equal(flat(up?.props.style).flexWrap, "wrap", "the actions row wraps like the real one");
  await act(() => { r.update(createElement(PaneHeadSkeleton, { theme, compact: false, title: true, actions: true })); });
  assert.equal(r.root.findAll((n: TestNode) => n.props?.testID === "follow-up-pr-waiting-slot").length, 0, "no slot when nothing waits");
  r.unmount();
});

test("the linked pane asks Home before the read and the page wires it", () => {
  const prs = readFileSync(new URL("../client/prs.tsx", import.meta.url), "utf8");
  assert.match(prs, /<PaneHeadSkeleton [^>]*waiting=\{!phone && !!ctx\.waitingForPr\?\.\(target\.key\)\}/);
  const index = readFileSync(new URL("../index.client.tsx", import.meta.url), "utf8");
  assert.match(index, /waitingForPr: key => waitingForPr\(home, key\)/);
});
