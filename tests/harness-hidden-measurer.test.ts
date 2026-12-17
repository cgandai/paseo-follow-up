// A hidden measuring node never widens the page (invariant 1025). 2026-12-17 full scan on Paseo 0.21.5: 12 phone scenes
// failed "scrolls sideways" (scrollWidth about twice the window) with nothing visible past the edge. Paseo's composer measures text in a
// hidden <textarea> on <body>, sized at the desktop width a harness page opens at and never resized after the scene
// narrows to phone width. Every harness context gets a rule that takes such a node out of the scrollable width; the scenes'
// own checks stay as they are.
import test from "node:test";
import assert from "node:assert/strict";
import * as harnessBrowser from "../scripts/harness-browser.mjs";

const { launchBrowser, launchPersistentContext } = harnessBrowser;
const mod = harnessBrowser as Record<string, unknown>;

type Script = { fn: unknown; arg: unknown };
const fakeContext = () => {
  const scripts: Script[] = [];
  return { scripts, async addInitScript(fn: unknown, arg: unknown) { scripts.push({ fn, arg }); }, async newPage() { return { once() {} }; }, async close() {} };
};
const hasRule = (scripts: Script[]) => scripts.some(s => s.fn === mod.HIDDEN_OUT_OF_FLOW && s.arg === mod.HIDDEN_MEASURER_RULE && s.fn !== undefined);

test("the rule takes a hidden body-level textarea out of the flow and keeps their size", () => {
  const rule = mod.HIDDEN_MEASURER_RULE as string;
  assert.equal(typeof rule, "string", "scripts/harness-browser.mjs exports HIDDEN_MEASURER_RULE");
  // Only a hidden textarea directly on <body>: visible content past the edge still widens the page.
  assert.match(rule, /^body > textarea\[style\*="visibility: hidden"\] \{/, "only a hidden textarea: a hidden layer's children can show later");
  assert.match(rule, /position: fixed !important/);
  assert.doesNotMatch(rule, /width|display|overflow/, "the node keeps its size, so what it measures doesn't change");
});

test("every launched context and a persistent context install the rule", async () => {
  const contexts: ReturnType<typeof fakeContext>[] = [];
  const chromium = { launch: async () => ({ newContext: async () => { const c = fakeContext(); contexts.push(c); return c; } }) };
  const browser = await launchBrowser(chromium, { headless: true });
  await browser.newContext({});
  await browser.newPage({});
  const persistent = fakeContext();
  await launchPersistentContext({ launchPersistentContext: async () => persistent }, "/tmp/profile", {});
  assert.equal(contexts.length, 2);
  assert.ok([...contexts, persistent].every(c => hasRule(c.scripts)), "every harness page gets HIDDEN_OUT_OF_FLOW");
});

test("the page script adds the rule once, waits for <head>, and never throws", () => {
  const fn = mod.HIDDEN_OUT_OF_FLOW as (rule: string) => void;
  assert.equal(typeof fn, "function");
  const g = globalThis as { document?: unknown };
  const before = g.document;
  const added: { id: string; textContent: string }[] = [];
  let ready: (() => void) | null = null;
  const doc: any = {
    head: null,
    getElementById: (id: string) => added.find(e => e.id === id) ?? null,
    createElement: () => ({ id: "", textContent: "" }),
    addEventListener: (_: string, f: () => void) => { ready = f; },
  };
  g.document = doc;
  try {
    fn("RULE");
    assert.equal(added.length, 0, "no <head> yet");
    doc.head = { appendChild: (e: { id: string; textContent: string }) => added.push(e) };
    ready!(); fn("RULE");
    assert.equal(added.length, 1);
    assert.equal(added[0]!.textContent, "RULE");
    g.document = { get head() { throw new Error("detached"); } };
    assert.doesNotThrow(() => fn("RULE"));
  } finally { g.document = before; }
});
