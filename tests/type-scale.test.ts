// text-follows-paseo-sizes (invariant 479): Follow-up's written sizes follow Paseo's Settings > Appearance >
// Interface size through one type scale (client/type-scale.tsx). Paseo 0.21 hands every surface `theme.fontSize`;
// older hosts hand none and Follow-up draws exactly as written. Both paths run the real Text, Field and the
// registration wrapper under the native stand-in.
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createElement as ce, type ComponentType } from "react";
const createElement = (type: unknown, props: unknown, ...kids: unknown[]) => ce(type as never, props as never, ...(kids as never[]));

register("./support/native/hooks.mjs", import.meta.url);
type Node = { type: unknown; props: Record<string, any>; children: unknown[] };
type Rendered = { root: { findAll(f: (n: Node) => boolean): Node[] }; unmount(): void };
const { create, act } = await import("react-test-renderer" as string) as { create: (el: unknown) => Rendered; act: (f: () => Promise<void> | void) => Promise<void> };
const { Text } = await import("../client/text");
const { Field } = await import("../client/field");
const scale = await import("../client/type-scale");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ROOT = join(import.meta.dirname, "..");

const colors = new Proxy({}, { get: () => "#888888" });
/** Paseo 0.21's theme at an Interface size: its ramp scaled by `base / 14` and rounded (Paseo appearance/apply.ts). */
const paseoTheme = (base: number) => {
  const r = base / 14, round = (n: number) => Math.round(n * r);
  return { colors, fontSize: { sm: round(12), base: round(14), lg: round(16), xl: round(18), "2xl": round(20), "3xl": round(22), "4xl": round(26), content: 15, code: 12 } };
};
const OLD_HOST: { colors: object; fontSize?: undefined } = { colors };

const written = { fontSize: 12, lineHeight: 17, color: "red" };

/** Registers `Surface` through the wrapped client, as index.client.tsx does, and draws it with `theme`. */
async function drawRegistered(theme: unknown) {
  const added: { Component: ComponentType<{ theme: unknown }> }[] = [];
  const host = { addScreen(c: { Component: ComponentType<{ theme: unknown }> }) { added.push(c); return () => {}; } };
  const Surface = () => createElement(Text, { style: written }, "Ready to merge");
  scale.withTypeScale(host as never).addScreen({ id: "s", title: "S", Component: Surface } as never);
  let r!: Rendered;
  await act(() => { r = create(createElement(added[0]!.Component, { theme })); });
  const style = r.root.findAll(n => n.type === "Text")[0]!.props.style;
  await act(() => r.unmount());
  return style as Record<string, unknown>;
}

test("an older host (no theme.fontSize) and Paseo's default size draw every written style untouched", async () => {
  assert.equal(scale.typeScaleOf(OLD_HOST), 1);
  assert.equal(scale.typeScaleOf(undefined), 1);
  // Each platform's own default: 14 on web and desktop, 15 in the phone app (the stand-in is Android).
  assert.equal(scale.typeScaleOf(paseoTheme(14), "web"), 1);
  assert.equal(scale.typeScaleOf(paseoTheme(15), "ios"), 1);
  assert.equal(scale.typeScaleOf(paseoTheme(15), "android"), 1);
  assert.equal(scale.typeScaleOf(paseoTheme(15), "web"), 15 / 14, "15 on web is a larger size");
  assert.equal(scale.typeScaleOf({ fontSize: { base: Number.NaN } }), 1, "an odd value is the default, never a broken size");
  // The very same style object reaches React Native: no visual change and no extra work at the default.
  assert.equal(scale.scaleTextStyle(written, 1), written);
  assert.equal(await drawRegistered(OLD_HOST), written);
  assert.equal(await drawRegistered(paseoTheme(15)), written, "the phone app at its default");
});

test("at a larger Interface size every written size scales as Paseo's ramp does, line height with it", async () => {
  for (const base of [12, 16, 18, 20]) {
    // On web a 12 here is Paseo's sm and a 14 its base, so Follow-up's text matches Paseo's own at every size.
    const theme = paseoTheme(base), web = scale.typeScaleOf(theme, "web");
    assert.equal(scale.scaleSize(12, web), theme.fontSize.sm, `12 at base ${base}`);
    assert.equal(scale.scaleSize(14, web), theme.fontSize.base);
    assert.equal(scale.scaleSize(18, web), theme.fontSize.xl);
    // The phone app (the stand-in) scales from its own default, 15.
    const style = await drawRegistered(theme);
    assert.equal(style.fontSize, Math.round(12 * base / 15));
    assert.equal(style.lineHeight, Math.round(17 * base / 15), "the line grows with its text, so nothing clips");
    assert.equal(style.color, "red", "everything else is the written style");
  }
});

test("the size reaches nested and portalled text, and a field's text and placeholder fit", async () => {
  const theme = paseoTheme(18);
  let r!: Rendered;
  await act(() => {
    r = create(createElement(scale.TypeScaleRoot, { theme },
      createElement(Text, { style: [{ fontSize: 13 }, { fontWeight: "600" }] }, "Outer ", createElement(Text, { style: { fontSize: 11 } }, "inner")),
      createElement(Field, { style: { fontSize: 13, lineHeight: 18 }, value: "", placeholder: "Search" })));
  });
  const texts = r.root.findAll(n => n.type === "Text").map(n => n.props.style);
  assert.deepEqual(texts.map(s => s.fontSize), [16, 13]); // 13 and 11 at 18/15
  assert.equal(texts[0].fontWeight, "600", "a style array is flattened, not dropped");
  const input = r.root.findAll(n => n.type === "TextInput")[0]!.props.style;
  assert.equal(input.fontSize, 16); assert.equal(input.lineHeight, 22);
  await act(() => r.unmount());
});

test("the wrapper leaves an older host's missing APIs missing and passes every other call through", () => {
  const calls: unknown[] = [];
  const host = { addCommandCenterItem(c: unknown) { calls.push(c); return () => {}; }, rpc: () => "rpc", paseo: { x: 1 } };
  const client = scale.withTypeScale(host as never) as unknown as Record<string, unknown> & typeof host;
  assert.equal(client.addSidebarView, undefined, "a guard like `typeof client.addSidebarView === 'function'` still sees an old host");
  assert.equal("addSidebarView" in client, false);
  assert.equal(client.rpc(), "rpc"); assert.equal(client.paseo, host.paseo);
  const item = { id: "x", onSelect() {} };
  client.addCommandCenterItem(item);
  assert.equal(calls[0], item, "a contribution without a Component is passed as it is");
});

test("every registration goes through the scaled client", async () => {
  // contribute() wraps the host once; nothing registers a Component on the raw host it was given.
  const entry = await readFile(join(ROOT, "index.client.tsx"), "utf8");
  assert.match(entry, /const scaled = withTypeScale\(host\);/);
  assert.match(entry, /withButtonVisibility\(scaled\)/);
  assert.deepEqual(entry.match(/\bhost\.add[A-Z]\w*\(/g) ?? [], [], "no add* call on the raw host");
  // The raw host goes only to the wrapper and to the inbox store, which registers nothing.
  assert.deepEqual([...entry.matchAll(/(\w+)\(host[,)]/g)].map(m => m[1]).sort(), ["createInboxStore", "withTypeScale"]);
});

test("a row's width estimates follow the scale, and are unchanged at the default", async () => {
  const h = await import("../shared/home.ts");
  const r = { title: "Billing retries", word: "Decision", line: "Fail with card_declined retry", mark: "2 running", rail: true, sendNow: false, read: true, holds: 12 };
  // At 1 every estimate is exactly the old one (an omitted ratio).
  assert.equal(h.lineBasis(r.line, 1), h.lineBasis(r.line));
  assert.equal(h.lineWidth(r.line, 1), h.lineWidth(r.line));
  assert.equal(h.lineFloor(r.line, 1), h.lineFloor(r.line));
  assert.equal(h.titleFloor(r.title, 1), h.titleFloor(r.title));
  assert.equal(h.rowReserve(r, 1), h.rowReserve(r));
  assert.equal(h.titleRoom(r, 1), h.titleRoom(r));
  assert.equal(h.titleMaxCss(r.title, 300, 1), h.titleMaxCss(r.title, 300));
  assert.equal(h.lineFloorCss(r.line, 300, 1), h.lineFloorCss(r.line, 300));
  assert.equal(h.lineWidth(r.line), Math.ceil((r.line.length + 1) * 5.6));
  // Larger text needs proportionally more room: a line is never cut beside blank space it could have used.
  const k = 18 / 14;
  assert.equal(h.lineWidth(r.line, k), Math.ceil((r.line.length + 1) * 5.6 * k));
  assert.ok(h.lineBasis(r.line, k) > h.lineBasis(r.line));
  assert.equal(h.lineFloor("x".repeat(200), k), Math.round(160 * k));
  assert.ok(h.rowReserve(r, k) > h.rowReserve(r));
  assert.ok(h.titleRoom(r, k) > h.titleRoom(r));
});

// Paseo's Content and Code sizes (Settings > Appearance, `theme.fontSize.content` / `.code`): an agent's words follow
// Content size and code follows Code size, as in Paseo's own chat; Follow-up's own UI text keeps the Interface size.
test("Content and Code sizes reach agent text and code; the UI text keeps the Interface size", async () => {
  const { RichText } = await import("../client/rich-text");
  // Defaults on each platform: every ratio is exactly 1.
  assert.deepEqual(scale.typeScalesOf({ fontSize: { base: 14, content: 15, code: 12 } }, "web"), { ui: 1, content: 1, code: 1 });
  assert.deepEqual(scale.typeScalesOf({ fontSize: { base: 15, content: 16, code: 12 } }, "android"), { ui: 1, content: 1, code: 1 });
  // A host that sends only `base` (or nothing) keeps the old behaviour: every role follows the Interface size.
  assert.deepEqual(scale.typeScalesOf({ fontSize: { base: 18 } }, "web"), { ui: 18 / 14, content: 18 / 14, code: 18 / 14 });
  assert.deepEqual(scale.typeScalesOf(OLD_HOST, "web"), { ui: 1, content: 1, code: 1 });

  // The phone stand-in at its default Interface size, Content 20 (of 16) and Code 18 (of 12).
  const theme = { colors, fontSize: { ...paseoTheme(15).fontSize, content: 20, code: 18 } };
  let r!: Rendered;
  await act(() => {
    r = create(createElement(scale.TypeScaleRoot, { theme },
      createElement(Text, { style: { fontSize: 12 } }, "Ready to merge"),
      createElement(RichText, { markdown: colors, style: { fontSize: 12, lineHeight: 16 } }, "Retry the charge.\n\n```\nnpm test\n```")));
  });
  const texts = r.root.findAll(n => n.type === "Text");
  const styleOf = (words: string) => {
    // Everything a node draws; the innermost Text that draws `words` is the one whose size they get.
    const own = (n: Node): string => n.children.map(c => typeof c === "string" ? c : own(c as Node)).join("");
    const hit = texts.filter(n => own(n).includes(words)).at(-1);
    assert.ok(hit, `no Text draws "${words}": ${texts.map(own).join(" | ")}`);
    return [hit!.props.style].flat(Infinity).reduce((a: Record<string, unknown>, s) => ({ ...a, ...(s as object) }), {});
  };
  assert.equal(styleOf("Ready to merge").fontSize, 12, "UI text: the Interface size is the default, so as written");
  assert.equal(styleOf("Retry the charge").fontSize, Math.round(12 * 20 / 16), "an agent's words follow Content size");
  assert.equal(styleOf("npm test").fontSize, 18, "a code block follows Code size (12 written = Paseo's default)");
  await act(() => r.unmount());
});

// Every agent-written RichText follows Content size, not only Markdown (the 2.9 question review: a question's background
// note and option lines stayed at the Interface size while the code block inside them grew). Unset, RichText is
// Content; a plain title inherits the size around it; a line Follow-up composes itself says `textRole="ui"`.
test("agent text without markdown follows Content size; a plain title and Follow-up's own lines keep the Interface size", async () => {
  const { RichText } = await import("../client/rich-text");
  const theme = { colors, fontSize: { ...paseoTheme(15).fontSize, content: 20, code: 18 } };
  const written = { fontSize: 13, lineHeight: 19 };
  let r!: Rendered;
  await act(() => {
    r = create(createElement(scale.TypeScaleRoot, { theme },
      createElement(RichText, { style: written }, "Keeps the retry budget at three attempts."),
      createElement(RichText, { style: written, numberOfLines: 2 }, "Ship the `retry` flag first."),
      createElement(RichText, { plain: true, style: written }, "Fix the flaky upload test"),
      createElement(RichText, { textRole: "ui", style: written }, "Merges when checks pass"),
      createElement(RichText, { textRole: "code", style: written }, "TypeError: undefined is not a function")));
  });
  const own = (n: Node): string => n.children.map(c => typeof c === "string" ? c : own(c as Node)).join("");
  const sizeOf = (words: string) => {
    const hit = r.root.findAll(n => n.type === "Text").filter(n => own(n).includes(words)).at(0);
    assert.ok(hit, `no Text draws "${words}"`);
    return ([hit!.props.style].flat(Infinity) as Record<string, unknown>[]).reduce((a, s) => ({ ...a, ...s }), {} as Record<string, unknown>);
  };
  const content = (n: number) => Math.round(n * 20 / 16);
  assert.deepEqual([sizeOf("retry budget").fontSize, sizeOf("retry budget").lineHeight], [content(13), content(19)], "an agent's plain words (an option's consequence, a question's note)");
  assert.equal(sizeOf("flag first").fontSize, content(13), "a clamped one-liner with inline Markdown");
  assert.equal(sizeOf("flaky upload").fontSize, 13, "a plain title inherits the Interface size around it");
  assert.equal(sizeOf("checks pass").fontSize, 13, "a line Follow-up writes itself");
  assert.equal(sizeOf("TypeError").fontSize, Math.round(13 * 18 / 12), "monospace text follows Code size");
  await act(() => r.unmount());
});

// The lines that opt out of Content size are Follow-up's own: each one is listed here with what it draws, so an agent's
// words can't be moved back to the Interface size without a reviewer seeing it.
test("only Follow-up's own lines opt out of Content size", async () => {
  const { readdir } = await import("node:fs/promises");
  const OWN_LINES: Record<string, number> = {
    "client/stacks.tsx": 1, // the in-flight PR action line ("#12 Fix login · Submitting to Graphite…")
    "client/questions.tsx": 3, // the answer heading's lead ("You answered"), the timeline's event line, and its detail unless the agent wrote it
    "client/merge-button.tsx": 1, // a held merge's line
    "client/needs-you.tsx": 3, // a merge row's scope line, and every title but a question's (Follow-up writes them), in both layouts
    "client/question-context.tsx": 1, // "About #12 · title"
    "client/option-list.tsx": 1, // the Something else row's label (only when the row is `own`; a lettered option stays Content)
  };
  const found: Record<string, number> = {};
  // An option label is drawn by OptionLabel (invariant 1029), which hands textRole to RichText.
  for (const f of await readdir(join(ROOT, "client"))) {
    if (!f.endsWith(".tsx")) continue;
    const n = ((await readFile(join(ROOT, "client", f), "utf8")).match(/<(?:RichText|OptionLabel)\b[^>]*\btextRole=(?:"ui"|\{[^}]*"ui")/g) ?? []).length;
    if (n) found[`client/${f}`] = n;
  }
  assert.deepEqual(found, OWN_LINES);
});

// CodeRabbit's review of #1095: Follow-up's own choices, the answer heading's two voices, an answer with `code`, and the
// brief's Show more estimate each follow the right size setting.
test("setup choices stay on Interface; an answer's words and code follow Content and Code; widths estimate at Content", async () => {
  const { OptionRow } = await import("../client/option-list");
  const { AnswerText } = await import("../client/your-questions");
  const { answerHeading } = await import("../shared/questions");
  const theme = { colors, fontSize: { ...paseoTheme(15).fontSize, content: 20, code: 18 } };
  const content = (n: number) => Math.round(n * 20 / 16), code = (n: number) => Math.round(n * 18 / 12);
  const row = (props: Record<string, unknown>) => createElement(OptionRow, { c: colors, selected: false, disabled: false, onPress: () => {}, compact: false, ...props });
  let roleScale = 0;
  const RoleProbe = () => { roleScale = scale.useRoleScale("content"); return null; };
  let r!: Rendered;
  await act(() => {
    r = create(createElement(scale.TypeScaleRoot, { theme },
      row({ letter: "A", label: "Semicolon", consequence: "Safe for comma decimals" }),
      row({ textRole: "ui", label: "Install updates for me", consequence: "Checks once a day" }),
      createElement(AnswerText, { style: { fontSize: 14, lineHeight: 20 }, theme: { colors } as never }, "Run `npm test` before the merge."),
      createElement(RoleProbe, null)));
  });
  const own = (n: Node): string => n.children.map(c => typeof c === "string" ? c : own(c as Node)).join("");
  const sizeOf = (words: string) => {
    // The innermost Text that draws `words` and sets a size: a nested piece without one inherits it.
    const flat = (n: Node) => ([n.props.style].flat(Infinity) as Record<string, unknown>[]).reduce((a, s) => ({ ...a, ...s }), {} as Record<string, unknown>);
    const hit = r.root.findAll(n => n.type === "Text").filter(n => own(n).includes(words) && flat(n).fontSize !== undefined).at(-1);
    assert.ok(hit, `no Text draws "${words}"`);
    return flat(hit!).fontSize;
  };
  assert.equal(sizeOf("Semicolon"), content(13), "an agent's option");
  assert.equal(sizeOf("Safe for comma"), content(12), "its consequence");
  assert.equal(sizeOf("Install updates"), 13, "a setup choice is Follow-up's own");
  assert.equal(sizeOf("Checks once a day"), 12, "and so is its hint");
  assert.equal(sizeOf("before the merge"), content(14), "an answer's words around `code`");
  assert.equal(sizeOf("npm test"), code(13), "the `code` inside it");
  assert.equal(roleScale, 20 / 16, "the brief's Show more estimate reads the Content ratio");
  await act(() => r.unmount());

  // "You answered" is Follow-up's; the option after it is the agent's. Something else is Follow-up's whole.
  const q = (choice: string) => ({ options: [{ letter: "A", label: "Semicolon" }], answer: { choice, at: "2026-01-01T00:00:00Z", by: "developer", words: choice === "A" ? undefined : "Tabs", delivery: { state: "sent", to: "a", messageId: "m", at: "2026-01-01T00:00:00Z", reason: null } } });
  const a = answerHeading(q("A") as never)!;
  assert.deepEqual([a.lead, a.agentWords, a.text.startsWith(a.lead) && a.text.endsWith(a.label)], ["You answered ", true, true]);
  assert.equal(answerHeading(q("other") as never)?.agentWords ?? false, false);
});
