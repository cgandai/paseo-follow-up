// a-hidden-sidebar-does-no-work (invariant 949): Follow-up's sidebar view is held while it is off screen (the host's
// `visible: false`, or on web an IntersectionObserver that can't see it), and draws as before where neither tells.
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createElement as ce, type ReactNode } from "react";
const createElement = (type: unknown, props: unknown, ...kids: unknown[]) => ce(type as never, props as never, ...(kids as never[]));

register("./support/native/hooks.mjs", import.meta.url);
type Node = { type: unknown; props: Record<string, any>; children: unknown[] };
type Rendered = { root: { findAll(f: (n: Node) => boolean): Node[] }; unmount(): void };
const { create, act } = await import("react-test-renderer" as string) as { create: (el: unknown, o?: unknown) => Rendered; act: (f: () => Promise<void> | void) => Promise<void> };
const hold = await import("../client/off-screen-hold");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ROOT = join(import.meta.dirname, "..");

/** React's Activity stand-in: records the mode it was given and draws its children. */
const modes: string[] = [];
function FakeActivity({ mode, children }: { mode: string; children?: ReactNode }) { modes.push(mode); return children as never; }

/** An IntersectionObserver stand-in the test drives. */
let report: ((v: boolean) => void) | null = null;
class FakeObserver {
  constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {}
  observe() { report = v => this.cb([{ isIntersecting: v }]); }
  disconnect() { report = null; }
}

const draw = async (props: Record<string, unknown>) => {
  modes.length = 0;
  let r!: Rendered;
  await act(() => { r = create(createElement(hold.HoldWhileHidden, props, createElement("Text", null, "rows")), { createNodeMock: () => ({}) }); });
  return r;
};

test("off screen is the host's false or an observer that can't see the view; unknown is shown", () => {
  assert.equal(hold.offScreen(undefined, null), false);
  assert.equal(hold.offScreen(true, null), false);
  assert.equal(hold.offScreen(false, null), true);
  assert.equal(hold.offScreen(undefined, false), true);
  assert.equal(hold.offScreen(true, false), true, "the window can't see it, whatever the host says");
  assert.equal(hold.offScreen(undefined, true), false);
  assert.equal(hold.hostActivity({}), null, "React before 19.2: nothing is held");
  assert.equal(hold.hostActivity({ Activity: FakeActivity }), FakeActivity);
});

test("the host's visible: false holds the list; true or no prop draws it", async () => {
  let r = await draw({ visible: false, activity: FakeActivity, platform: "android" });
  assert.equal(modes.at(-1), "hidden");
  await act(() => r.unmount());
  r = await draw({ visible: true, activity: FakeActivity, platform: "android" });
  assert.equal(modes.at(-1), "visible");
  await act(() => r.unmount());
  r = await draw({ activity: FakeActivity, platform: "android", observer: FakeObserver });
  assert.equal(modes.at(-1), "visible", "native without the prop: as today, even with an observer around");
  assert.equal(report, null, "no observer on native");
  await act(() => r.unmount());
});

test("on web the observer holds the list while the drawer is closed and lets it catch up when it opens", async () => {
  const r = await draw({ activity: FakeActivity, platform: "web", observer: FakeObserver });
  assert.equal(modes.at(-1), "visible", "shown until the observer says otherwise");
  assert.ok(report, "the view's box is observed");
  await act(() => report!(false));
  assert.equal(modes.at(-1), "hidden");
  await act(() => report!(true));
  assert.equal(modes.at(-1), "visible");
  await act(() => r.unmount());
  assert.equal(report, null, "the observer is released with the view");
});

test("without Activity the children draw as they are", async () => {
  const r = await draw({ visible: false, activity: null, platform: "web", observer: FakeObserver });
  assert.equal(modes.length, 0);
  assert.equal(r.root.findAll(n => n.type === "Text").length, 1);
  await act(() => r.unmount());
});

test("the registered sidebar view is held", async () => {
  const src = await readFile(join(ROOT, "client/sidebar-view.tsx"), "utf8");
  assert.match(src, /const NeedsYouSidebar = \(view: SidebarViewProps\) => <HeldSidebar visible=\{\(view as \{ visible\?: unknown \}\)\.visible\}>/);
  assert.match(src, /return <HoldWhileHidden visible=\{visible\}>\{children\}<\/HoldWhileHidden>;/);
});
