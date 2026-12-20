// text-follows-paseo-sizes (invariant 479) on the Pull requests page: a PR's description, its reviews and thread
// comments are people's and agents' writing, so they read at Paseo's Content size (15 on web and desktop, 16 in the
// phone app, at the default) and follow the Content size setting, never Follow-up's small Interface body (13).
// 2026-12-20, the developer: "The PR desc text font is too small, make it regular size or even configurable".
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createElement as ce } from "react";
const createElement = (type: unknown, props: unknown, ...kids: unknown[]) => ce(type as never, props as never, ...(kids as never[]));

register("./support/native/hooks.mjs", import.meta.url);
type Node = { type: unknown; props: Record<string, any>; children: unknown[] };
type Rendered = { root: { findAll(f: (n: Node) => boolean): Node[] }; unmount(): void };
const { create, act } = await import("react-test-renderer" as string) as { create: (el: unknown) => Rendered; act: (f: () => Promise<void> | void) => Promise<void> };
const scale = await import("../client/type-scale");
const { text } = await import("../client/kit");
const { RichText } = await import("../client/rich-text");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ROOT = join(import.meta.dirname, "..");
const colors = new Proxy({}, { get: () => "#888888" }) as never;

test("the reading style is Paseo's default Content size on each platform", () => {
  const desk = text(colors, false).reading, phone = text(colors, true).reading;
  assert.equal(desk.fontSize, scale.paseoDefaultContent("web"), "desktop and web: 15, as Paseo's chat");
  assert.equal(phone.fontSize, scale.paseoDefaultContent("android"), "the phone app: 16");
  assert.ok(desk.fontSize > text(colors, false).body.fontSize, "larger than Follow-up's Interface body");
  assert.ok(desk.lineHeight >= desk.fontSize * 1.4 && phone.lineHeight >= phone.fontSize * 1.4, "a reading line height");
});

test("a PR's words draw at the reading size and follow Content size; Follow-up's labels keep Interface", async () => {
  // Content raised to 18.
  const theme = { colors, fontSize: { base: 15, content: 18, code: 12 } };
  const reading = text(colors, false).reading;
  let r!: Rendered;
  await act(() => {
    r = create(createElement(scale.TypeScaleRoot, { theme },
      createElement(RichText, { markdown: colors, style: reading }, "Moves the retry budget into the config.\n\n- keeps three attempts\n\n```\nnpm run check\n```")));
  });
  const own = (n: Node): string => n.children.map(c => typeof c === "string" ? c : own(c as Node)).join("");
  const styleOf = (words: string) => {
    const hit = r.root.findAll(n => n.type === "Text").filter(n => own(n).includes(words)).at(-1);
    assert.ok(hit, `no Text draws "${words}"`);
    return ([hit!.props.style].flat(Infinity) as Record<string, unknown>[]).reduce((a, s) => ({ ...a, ...s }), {} as Record<string, unknown>);
  };
  // The stand-in is the phone app (default Content 16); 15 written follows Content 18 by the same ratio.
  const grown = Math.round(15 * 18 / scale.paseoDefaultContent());
  assert.equal(styleOf("retry budget").fontSize, grown, "the reading size × Content ratio");
  assert.equal(styleOf("three attempts").fontSize, grown, "a bullet reads at the same size");
  assert.equal(styleOf("npm run check").fontSize, 12, "a code block follows Code size, unchanged");
  await act(() => r.unmount());
});

test("every RichText on the PR page draws people's words with the reading style, never the Interface body", async () => {
  const detail = await readFile(join(ROOT, "client/pr-detail.tsx"), "utf8");
  const review = await readFile(join(ROOT, "client/pr-review.tsx"), "utf8");
  for (const [name, src] of [["pr-detail", detail], ["pr-review", review]] as const) {
    const tags = src.match(/<RichText\b[^>]*>/g) ?? [];
    assert.ok(tags.length > 0, name);
    for (const tag of tags) {
      if (/\bplain\b/.test(tag)) continue; // a one-line title inherits the label around it
      assert.doesNotMatch(tag, /style=\{\[?t[x]?\.body\b/, `${name}: ${tag}`);
    }
  }
  // The description, a sent review and the reviewer's own pending comments pass the reading style down.
  assert.match(detail, /<ReviewDescription [^>]*style=\{t\.reading\}/);
  assert.match(detail, /<RichText markdown=\{c\} style=\{t\.reading\}>\{bodyMarkdown\(description\.body\)\}/);
  assert.match(detail, /<ReviewBodyView [^>]*style=\{tx\.reading\}/);
  assert.match(detail, /<RichText markdown=\{c\} style=\{tx\.reading\}>\{bodyMarkdown\(m\.body\)\}/);
  assert.match(review, /<RichText markdown=\{c\} style=\{t\.reading\}>\{cm\.body\}/);
});

test("the description's loading lines are the reading lines, at the Content ratio, so nothing jumps", async () => {
  const detail = await readFile(join(ROOT, "client/pr-detail.tsx"), "utf8");
  const skel = await readFile(join(ROOT, "client/prs-skeleton.tsx"), "utf8");
  assert.match(detail, /<SkeletonText [^>]*lineHeight=\{readingLine\}/);
  assert.match(detail, /const readingLine = scaleSize\(t\.reading\.lineHeight, useRoleScale\("content"\)\)/);
  assert.match(skel, /const lh = scaleSize\(text\(theme\.colors, compact\)\.reading\.lineHeight, useRoleScale\("content"\)\)/);
});

test("a quoted line of the description follows Content size too", async () => {
  const review = await readFile(join(ROOT, "client/pr-review.tsx"), "utf8");
  const quotes = review.match(/<Text numberOfLines=\{4\}[^>]*fontStyle: "italic"[^>]*>/g) ?? [];
  assert.equal(quotes.length, 2);
  assert.equal((review.match(/<TextRole role="content"><Text numberOfLines=\{4\}/g) ?? []).length, 2);
});
