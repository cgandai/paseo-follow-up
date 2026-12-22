// a-click-draws-in-its-frame (invariant 1143), F6: Home → Pull requests draws the list kept from the last visit in its
// first frame, while its read runs (client/prs-kept.ts through the last-known seam, invariants 213 and 873), and that
// copy never acts (invariant 489): every press waits for the server's read. Invented data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultScheduler, notifyManager, QueryClientProvider } from "@tanstack/react-query";
import { act, create, createElement, theme, type Rendered, type TestNode } from "./support/render";
import { testQueryClient } from "./support/query-client";
import { until } from "./support/until";
import { tempDir, trackPersistence } from "./support/store-temp-dir";
import { checkedApi } from "./support/checked-graphql";
import { emptyReviewerConfig, reviewerConfig, setReviewerConfig } from "../shared/reviewers";
import { MOVED_MS } from "../shared/steady-rows";
import { encodeLastKnown, decodeLastKnown, hostedKey, LAST_KNOWN_MAX_CHARS, LAST_KNOWN_PREFIX } from "../shared/last-known";
import { PrInbox, type PrInboxDeps } from "../server/pr-inbox";
import type { PrInboxView } from "../shared/pr-inbox";
import { NOW } from "./support/inbox-pr";

const { PrsPage } = await import("../client/prs");
const { rpc, rpcCalls } = await import("./support/native/plugin-client.mjs" as string) as { rpc: { reply: (name: string, input: unknown) => unknown }; rpcCalls: { name: string; input: any }[] };
const seam = await import("../client/last-known");

const KEY = "example/app#7312";
const node = (n: number) => ({
  number: n, title: `Trim the sync queue ${n}`, url: `https://github.com/example/app/pull/${n}`, state: "OPEN", isDraft: false,
  updatedAt: "2026-03-10T09:00:00Z", additions: 6, deletions: 2, changedFiles: 1, baseRefName: "main", headRefName: `feat/trim-${n}`, headRefOid: `fab${n}`,
  author: { login: "noa-dev", name: "Noa Park" }, repository: { nameWithOwner: "example/app", viewerPermission: "WRITE" },
  reviewDecision: "REVIEW_REQUIRED", mergeStateStatus: "BLOCKED", mergeable: "MERGEABLE", isInMergeQueue: false, autoMergeRequest: null,
  commits: { nodes: [] }, reviewRequests: { nodes: [] }, latestReviews: { nodes: [] }, reviewThreads: { totalCount: 0, nodes: [] }, labels: { nodes: [] },
});
const deps = (dir: string, nodes = [node(7312)]): PrInboxDeps => ({
  dir, now: () => NOW, on: () => true, workspaceOf: async () => null,
  repoApi: checkedApi({ graphql: async () => { throw new Error("no GitHub read expected"); } }),
  api: checkedApi({ accounts: async () => ["noa-dev"], graphqlAs: async () => ({ data: { viewer: { login: "noa-dev" }, rateLimit: { remaining: 4990, limit: 5000, cost: 1, resetAt: "2026-03-10T13:00:00Z" }, open: { nodes }, merged: { nodes: [] }, requested: { nodes: [] } } }) }),
  act: async () => { throw new Error("no batch expected from the worker"); },
});

/** One real worker read, for the page's view shape. */
async function baseView(t: import("node:test").TestContext, nodes?: ReturnType<typeof node>[]): Promise<PrInboxView> {
  const dir = await tempDir(t, "prs-last-known-");
  const inbox = trackPersistence(dir, new PrInbox(deps(dir, nodes)));
  const v = await inbox.read({ wait: true });
  await inbox.close();
  return { ...v, outcomes: {}, reading: false };
}

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); }, clear: () => m.clear(),
  };
}
function withStorage(t: import("node:test").TestContext): Storage {
  const g = globalThis as { localStorage?: Storage };
  const before = g.localStorage; const s = memoryStorage(); g.localStorage = s;
  t.after(async () => { g.localStorage = before; (await import("../client/prs-kept")).resetKeptPrs(); });
  return s;
}
async function withReviewers(t: import("node:test").TestContext) {
  const saved = reviewerConfig(); t.after(() => setReviewerConfig(saved));
  setReviewerConfig({ ...emptyReviewerConfig(), repos: { "example/app": [{ login: "lev-q", name: null }] } });
}

const textOf = (n: TestNode | string): string => typeof n === "string" ? n : n.children.map(textOf).join("");
const labelled = (r: Rendered, label: string) => r.root.findAll(n => n.props.accessibilityRole === "button" && (n.props.accessibilityLabel === label || n.props.title === label) && typeof n.type !== "string");
const pageText = (r: Rendered) => textOf(r.root);

/** The page, whose follow.pr-inbox answers only once `release` is called (a slow host). */
async function slowPage(t: import("node:test").TestContext, served: PrInboxView, page: { compact?: boolean; params?: object } = {}) {
  const prior = rpc.reply;
  rpcCalls.length = 0;
  let release!: () => void; const gate = new Promise<void>(res => { release = res; });
  rpc.reply = (name, _input) => name === "follow.pr-inbox" ? gate.then(() => structuredClone(served))
    : name === "follow.pr-batch" ? { batch: "b1", boot: "w1", refused: [], results: [{ key: KEY, state: "submitted", result: "" }] }
    : null;
  const client = testQueryClient({ defaultOptions: { queries: { retry: false } } });
  notifyManager.setScheduler(cb => cb()); t.after(() => notifyManager.setScheduler(defaultScheduler));
  const orig = console.error; console.error = () => {};
  let r!: Rendered;
  await act(() => { r = create(createElement(QueryClientProvider, { client }, createElement(PrsPage, { theme, compact: page.compact ?? false, params: page.params ?? {}, deps: {} }))); });
  t.after(async () => { release(); await act(() => { r.unmount(); }); client.clear(); rpc.reply = prior; console.error = orig; });
  return { r, client, release };
}

const keptRecord = (view: PrInboxView, hosts: string | null = null) => encodeLastKnown({ hosts, view }, Date.now())!;

test("a-click-draws-in-its-frame: the page's first frame draws the list kept from the last visit, before its read answers", async t => {
  await withReviewers(t);
  const store = withStorage(t);
  const base = await baseView(t);
  const fiveMinutesAgo = Date.now() - 5 * 60_000;
  store.setItem(LAST_KNOWN_PREFIX + "prs", keptRecord({ ...base, at: fiveMinutesAgo }));
  const { r } = await slowPage(t, { ...base, at: Date.now() });
  // The read is still out: what the page shows is the kept copy.
  assert.ok(rpcCalls.some(c => c.name === "follow.pr-inbox"), "the page's read went out");
  assert.match(pageText(r), /Trim the sync queue 7312/, `the kept row in the first frame: ${pageText(r).slice(0, 300)}`);
  assert.match(pageText(r), /Updated 5m ago/, "the header says how old the kept copy is");
});

test("a-click-draws-in-its-frame: a kept copy never acts; once the server's read lands the same press runs", async t => {
  await withReviewers(t);
  const store = withStorage(t);
  const base = await baseView(t);
  store.setItem(LAST_KNOWN_PREFIX + "prs", keptRecord({ ...base, at: Date.now() - 60_000 }));
  const { r, client, release } = await slowPage(t, { ...base, at: Date.now() });
  await act(async () => { await until(() => pageText(r).includes("Trim the sync queue 7312"), "the kept list"); });
  // Past the moved-row window, so a refusal is the kept copy's, not invariant 489's moved row.
  const placed = performance.now();
  await act(async () => { await until(() => performance.now() - placed > MOVED_MS, "the list's move window to pass"); });
  const [add] = labelled(r, "Add reviewers");
  assert.ok(add, `the kept row draws its button: ${pageText(r).slice(0, 300)}`);
  await act(async () => { add!.props.onPress(); });
  assert.equal(rpcCalls.filter(c => c.name === "follow.pr-batch").length, 0, "no batch from the kept copy");
  assert.match(pageText(r), /Still updating\. Nothing was done/, "the list's own slot says why nothing was done");
  // The server's read lands: the press acts.
  await act(async () => { release(); await until(() => !client.isFetching(), "the page's read"); });
  const placedAgain = performance.now();
  await act(async () => { await until(() => performance.now() - placedAgain > MOVED_MS, "the move window again"); });
  const [again] = labelled(r, "Add reviewers");
  await act(async () => { again!.props.onPress(); });
  await act(async () => { await until(() => rpcCalls.some(c => c.name === "follow.pr-batch"), "the batch"); });
  assert.deepEqual(rpcCalls.find(c => c.name === "follow.pr-batch")!.input.keys, [KEY]);
});

for (const phone of [false, true]) test(`a-click-draws-in-its-frame: a PR opened from the kept copy is marked read once the server's read lands (${phone ? "its phone page" : "a row press"})`, async t => {
  await withReviewers(t);
  const store = withStorage(t);
  const base = { ...await baseView(t), seen: {} };
  store.setItem(LAST_KNOWN_PREFIX + "prs", keptRecord({ ...base, at: Date.now() - 60_000 }));
  const { r, client, release } = await slowPage(t, { ...base, at: Date.now() }, phone ? { compact: true, params: { item: KEY } } : {});
  if (!phone) {
    const [row] = r.root.findAll(n => typeof n.type !== "string" && n.props.accessibilityRole === "button" && n.props["aria-selected"] !== undefined && /7312/.test(String(n.props.accessibilityLabel)));
    assert.ok(row, "the kept row opens");
    await act(async () => { row!.props.onPress({}); });
  }
  const seen = () => rpcCalls.filter(c => c.name === "follow.pr-seen");
  assert.equal(seen().length, 0, "the kept copy sends nothing");
  await act(async () => { release(); await until(() => !client.isFetching({ queryKey: ["follow-up", "prs"] }) && !client.isFetching(), "the page's read"); });
  await act(async () => { await until(() => seen().length > 0, "the read mark"); });
  assert.deepEqual(seen().map(c => c.input), [{ key: KEY, updatedAt: base.prs[0]!.updatedAt }]);
});

test("a-click-draws-in-its-frame: a copy kept for another set of hosts is never drawn", async t => {
  await withReviewers(t);
  const store = withStorage(t);
  const base = await baseView(t);
  store.setItem(LAST_KNOWN_PREFIX + "prs", keptRecord(base, "host-a|host-b"));
  const { r } = await slowPage(t, base);
  assert.doesNotMatch(pageText(r), /Trim the sync queue 7312/, "one host's page never draws the merged list of two");
});

test("a-click-draws-in-its-frame: the page's read is kept small, without the actions' state, and recalled as drawn", async t => {
  withStorage(t);
  const kept = await import("../client/prs-kept");
  const base = await baseView(t, Array.from({ length: 60 }, (_, i) => node(7000 + i)));
  const view: PrInboxView = { ...base, boot: "w9", reading: true, error: "rate limited", waitUntil: Date.now() + 60_000,
    outcomes: { [KEY]: { action: "merge", state: "running", result: "", at: NOW, batch: "b7" } } };
  const small = kept.keptPrsView(view);
  assert.deepEqual(small.outcomes, {}, "no outcome: a kept copy never runs or settles a batch");
  assert.equal(small.boot, undefined); assert.equal(small.reading, undefined);
  assert.equal(small.error, null, "a past read's error never stands in for the copy's age");
  assert.equal(small.waitUntil, null);
  assert.deepEqual(small.prs, view.prs, "every row as drawn");
  kept.notePrsRead(null, view);
  seam.keepLastKnown();
  const text = (globalThis as { localStorage: Storage }).localStorage.getItem(LAST_KNOWN_PREFIX + "prs");
  assert.ok(text, "kept on the client's stop");
  // A row is what it draws (~700 chars): a developer with hundreds of open PRs still fits the seam's 400K cap; past it the
  // seam keeps nothing (the page reads as before), never a part of the list.
  assert.ok(text.length < view.prs.length * 1_000, `small: ${text.length} chars for ${view.prs.length} PRs`);
  assert.ok(text.length < LAST_KNOWN_MAX_CHARS);
  kept.resetKeptPrs();
  const back = kept.keptPrs(null);
  assert.ok(back && kept.isKeptPrs(back), "recalled, and marked as the kept copy");
  assert.equal(back!.prs.length, 60);
  assert.equal(kept.keptPrs("host-a|host-b"), null, "another set of hosts: none");
  assert.equal(kept.isKeptPrs(view), false, "the server's read is never the kept copy");
});

test("a-click-draws-in-its-frame: only a list that was read is kept, and a failed or unfinished read leaves the last good copy", async t => {
  const store = withStorage(t);
  const kept = await import("../client/prs-kept");
  const base = await baseView(t);
  const starting: PrInboxView = { ...base, at: null, reading: true, prs: [] };
  const failed: PrInboxView = { ...base, error: "GitHub didn't answer", prs: [] };
  const paused: PrInboxView = { ...base, waitUntil: Date.now() + 60_000, prs: [] };
  const bad = { starting, failed, paused };
  for (const [name, view] of Object.entries(bad)) {
    kept.notePrsRead(null, view);
    seam.keepLastKnown();
    assert.equal(store.getItem(LAST_KNOWN_PREFIX + "prs"), null, `${name}: nothing kept, so no later visit claims an empty list`);
    assert.equal(kept.keptPrs(null), null, `${name}: nothing drawn`);
  }
  // A good copy from the last session survives them, and so does one read in this session.
  store.setItem(LAST_KNOWN_PREFIX + "prs", keptRecord(base));
  for (const session of ["the last", "this"]) {
    kept.resetKeptPrs();
    if (session === "this") kept.notePrsRead(null, base);
    for (const [name, view] of Object.entries(bad)) {
      kept.notePrsRead(null, view);
      seam.keepLastKnown();
      assert.equal(kept.keptPrs(null)?.prs.length, base.prs.length, `${name}: ${session} session's good copy is still drawn`);
      assert.match(store.getItem(LAST_KNOWN_PREFIX + "prs") ?? "", /Trim the sync queue 7312/, `${name}: and still kept`);
    }
  }
  // An empty list that was really read is a true one.
  kept.notePrsRead(null, { ...base, prs: [] });
  assert.equal(kept.keptPrs(null)?.prs.length, 0);
});

test("a-click-draws-in-its-frame: on the phone's PR page a refused press says why", async t => {
  await withReviewers(t);
  const store = withStorage(t);
  const base = await baseView(t);
  store.setItem(LAST_KNOWN_PREFIX + "prs", keptRecord({ ...base, at: Date.now() - 60_000 }));
  const { r } = await slowPage(t, { ...base, at: Date.now() }, { compact: true, params: { item: KEY } });
  const [add] = labelled(r, "Add reviewers");
  assert.ok(add, `the dock draws its button: ${pageText(r).slice(0, 300)}`);
  await act(async () => { add!.props.onPress(); });
  assert.equal(rpcCalls.filter(c => c.name === "follow.pr-batch").length, 0, "no batch from the kept copy");
  assert.match(pageText(r), /Still updating\. Nothing was done/, "the hint is on the page the press was on");
});

test("a-click-draws-in-its-frame: a worker still on its first read never replaces the kept list, and the read mark waits for the read that finished", async t => {
  await withReviewers(t);
  const store = withStorage(t);
  const base = { ...await baseView(t), seen: {} };
  store.setItem(LAST_KNOWN_PREFIX + "prs", keptRecord({ ...base, at: Date.now() - 60_000 }));
  const { r, client, release } = await slowPage(t, { ...base, at: null, reading: true, prs: [] });
  const [row] = r.root.findAll(n => typeof n.type !== "string" && n.props.accessibilityRole === "button" && n.props["aria-selected"] !== undefined && /7312/.test(String(n.props.accessibilityLabel)));
  await act(async () => { row!.props.onPress({}); });
  await act(async () => { release(); await until(() => !client.isFetching(), "the unfinished reply"); });
  const seen = () => rpcCalls.filter(c => c.name === "follow.pr-seen");
  assert.match(pageText(r), /Trim the sync queue 7312/, "the kept rows stay, not the loading shapes");
  assert.equal(seen().length, 0, "nothing is marked from an unfinished reply");
  // The read finishes, without that PR in it: the version that was opened is still the one marked.
  await act(async () => { client.setQueryData(["follow-up", "prs"], { ...base, at: Date.now(), prs: [] }); });
  assert.deepEqual(seen().map(c => c.input), [{ key: KEY, updatedAt: base.prs[0]!.updatedAt }]);
});

test("a-click-draws-in-its-frame: a session that never opened the page leaves the kept list alone", async t => {
  const store = withStorage(t);
  const base = await baseView(t);
  store.setItem(LAST_KNOWN_PREFIX + "prs", keptRecord(base));
  await import("../client/prs-kept");
  seam.keepLastKnown();
  assert.ok(store.getItem(LAST_KNOWN_PREFIX + "prs"), "still there for the next visit");
});

test("a-click-draws-in-its-frame: with several hosts the list is kept under this copy's own host", async t => {
  const store = withStorage(t);
  const g = globalThis as { __followUpClients?: { count: number } };
  const before = g.__followUpClients?.count ?? 0;
  g.__followUpClients = { count: 2 }; t.after(() => { g.__followUpClients = { count: before }; });
  seam.noteFleetHost("host-a");
  const kept = await import("../client/prs-kept");
  const base = await baseView(t);
  kept.notePrsRead("host-a|host-b", base);
  seam.keepLastKnown();
  assert.equal(store.getItem(LAST_KNOWN_PREFIX + "prs"), null, "never as one host's record");
  const hosted = store.getItem(hostedKey("host-a", "prs"));
  assert.ok(hosted, "under host-a's own key");
  const decoded = decodeLastKnown(hosted, (await import("zod")).z.object({ hosts: (await import("zod")).z.string().nullable() }).passthrough(), Date.now(), undefined, "host-a");
  assert.equal(decoded?.hosts, "host-a|host-b", "with the hosts it merged");
});
