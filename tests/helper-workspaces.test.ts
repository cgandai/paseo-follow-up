import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { helperOnlyWorkspaces, isHelperAgent, isHelperLabel, seeAgent, type HelperAgentFacts, type HelperMemo } from "../shared/helper-workspaces";
import { HelperWorkspaces } from "../server/helper-workspaces";
import { DaemonDirectory } from "../server/directory";
import { isWorkspaceRoot } from "../server/workspace-agent";
import { buildHome } from "../shared/home";
import { arrangeHome, DEFAULT_HOME_VIEW } from "../shared/home-arrange";
import type { Agent, Daemon, withDaemon } from "../server/daemon";
import { tempDir, testStore } from "./support/store-temp-dir";
import { bundleStores, fakeHost, settle } from "./client-stores";
import { clock, workspace } from "./fixtures";

/**
 * background-only-workspaces-never-list (invariant 1164): a workspace whose agents, live or remembered archived, were all
 * helpers (Paseo's background flag, or the helper label with any value) is never listed anywhere, and never Finished.
 * A workspace with one real agent is listed. A helper-only workspace is a background workspace: Show background on lists
 * it. Any `<plugin>.helper` label counts; no plugin name is built in. Fixtures: invented ids and titles only.
 */

/** Smart Session's label, as one example of `<plugin>.helper`. */
const HELPER_LABEL = "smart-session.helper";

const snapshot = (id: string, patch: Partial<Agent> = {}): Agent => ({ id, workspaceId: "w-shared", provider: "claude", cwd: "/fixture", createdAt: "2026-12-21T00:00:00Z", status: "idle", labels: {}, lastUserMessageAt: null, pendingPermissions: [], ...patch });
const helper = (id: string, workspaceId: string, patch: Partial<Agent> = {}) => snapshot(id, { workspaceId, background: true, labels: { [HELPER_LABEL]: "publish-as", "paseo.parent-agent-id": "caller" }, ...patch });
const real = (id: string, workspaceId: string, patch: Partial<Agent> = {}) => snapshot(id, { workspaceId, ...patch });

test("a helper is the background flag, or any <plugin>.helper label with any value", () => {
  assert.equal(isHelperAgent({ background: true }), true);
  assert.equal(isHelperAgent({ labels: { [HELPER_LABEL]: "publish-as" } }), true);
  assert.equal(isHelperAgent({ labels: { [HELPER_LABEL]: "" } }), true, "any value");
  assert.equal(isHelperAgent({ labels: { [HELPER_LABEL]: "x" }, background: false }), true, "the label alone");
  assert.equal(isHelperAgent({ labels: { "acme-tools.helper": "lint" } }), true, "another plugin's helper label");
  for (const key of ["smart-session.helper", "acme.helper", "a.b.helper"]) assert.equal(isHelperLabel(key), true, key);
  for (const key of [".helper", "helper", "acme.helpers", "acme.helper.kind", "acme-helper"]) assert.equal(isHelperLabel(key), false, key);
  for (const a of <HelperAgentFacts[]>[{}, { background: false }, { labels: { "paseo.parent-agent-id": "caller" } }, { labels: { "acme.helpers": "x" } }, null, undefined]) assert.equal(isHelperAgent(a), false, JSON.stringify(a));
});

test("background-only-workspaces-never-list: the grid (live helper, archived helper, mixed, tracked, unseen)", () => {
  const see = (agents: Agent[]) => agents.reduce<HelperMemo>((m, a) => seeAgent(m, a), {});
  type Case = { name: string; seen: Agent[]; live?: Agent[]; tracked?: string[]; hidden: boolean };
  const cases: Case[] = [
    // Today's shape: one shared workspace, each helper archived seconds after its run; the workspace stays.
    { name: "live helper", seen: [helper("h1", "w-shared")], live: [], hidden: true },
    { name: "archived helper", seen: [helper("h1", "w-shared", { archivedAt: "2026-12-21T09:00:00Z" })], hidden: true },
    { name: "many helpers, all archived", seen: [1, 2, 3].map(i => helper(`h${i}`, "w-shared", { archivedAt: "2026-12-21T09:00:00Z" })), hidden: true },
    { name: "label only, not background", seen: [snapshot("h1", { workspaceId: "w-shared", labels: { [HELPER_LABEL]: "publish-as" } })], hidden: true },
    { name: "another plugin's <plugin>.helper label", seen: [snapshot("h1", { workspaceId: "w-shared", labels: { "acme-tools.helper": "lint" } })], hidden: true },
    // Old shape: one workspace per helper, the agent gone.
    { name: "old shape, helper gone", seen: [helper("h9", "w-shared", { archivedAt: "2026-12-20T09:00:00Z" })], live: [], hidden: true },
    { name: "mixed: one real agent live", seen: [helper("h1", "w-shared")], live: [real("r1", "w-shared")], hidden: false },
    { name: "mixed: one real agent remembered archived", seen: [helper("h1", "w-shared"), real("r1", "w-shared", { archivedAt: "2026-12-21T08:00:00Z" })], hidden: false },
    { name: "mixed: real first, helper later (the caller's own workspace)", seen: [real("r1", "w-shared"), helper("h1", "w-shared")], hidden: false },
    { name: "tracked by Follow-up", seen: [helper("h1", "w-shared")], tracked: ["w-shared"], hidden: false },
    { name: "never seen a helper", seen: [real("r1", "w-shared")], hidden: false },
    { name: "seen nothing", seen: [], hidden: false },
  ];
  for (const c of cases) assert.equal(helperOnlyWorkspaces(see(c.seen), c.live ?? [], c.tracked ?? []).includes("w-shared"), c.hidden, c.name);
});

test("the memo learns only what's new: the same object back when nothing moved, real sticks", () => {
  const m1 = seeAgent({}, helper("h1", "w-shared"));
  assert.deepEqual(m1, { "w-shared": { helper: true, real: false } });
  assert.equal(seeAgent(m1, helper("h2", "w-shared")), m1, "another helper: nothing new");
  const m2 = seeAgent(m1, real("r1", "w-shared"));
  assert.deepEqual(m2["w-shared"], { helper: true, real: true });
  assert.equal(seeAgent(m2, helper("h3", "w-shared")), m2);
  const none: HelperMemo = {};
  assert.equal(seeAgent(none, snapshot("x", { workspaceId: undefined })), none, "no workspace: nothing");
});

test("the worker's memo survives a restart and tells Home's feed only on a change", async t => {
  const dir = await tempDir(t, "follow-helper-ws-");
  let changes = 0;
  const memo = testStore(HelperWorkspaces, dir, () => { changes++; });
  memo.see([helper("h1", "w-shared"), real("r1", "w-real")]);
  memo.see([helper("h2", "w-shared", { archivedAt: "2026-12-21T09:00:00Z" })]);
  assert.equal(changes, 1, "the second helper changed nothing");
  await memo.flush();
  const file = JSON.parse(await readFile(join(dir, "helper-workspaces.json"), "utf8"));
  assert.deepEqual(file.workspaces["w-shared"], { helper: true, real: false });
  const again = testStore(HelperWorkspaces, dir);
  assert.deepEqual(again.hidden([], []), ["w-shared"], "after a restart, with every helper archived and none listed");
  assert.deepEqual(again.hidden([real("r2", "w-shared")], []), [], "a real agent there now lists it");
  const bounded = testStore(HelperWorkspaces, await tempDir(t, "follow-helper-ws-cap-"), () => undefined, 2);
  bounded.see([helper("a", "w-1"), helper("b", "w-2"), helper("c", "w-3")]);
  assert.deepEqual(Object.keys(bounded.snapshot()), ["w-2", "w-3"], "oldest first out");
});

test("the directory hears every agent, then drops helpers (background or labelled) from its rows", async () => {
  const agents = [real("main", "w-real"), helper("bg", "w-shared"), snapshot("labelled", { workspaceId: "w-shared", labels: { [HELPER_LABEL]: "publish-as" } })];
  // Paseo's list leaves background agents out but would list a labelled one that isn't background.
  const client = {
    fetchAgents: async () => ({ entries: agents.filter(a => !a.background).map(agent => ({ agent })), pageInfo: { hasMore: false, nextCursor: null } }),
    fetchWorkspaces: async () => ({ entries: [{ id: "w-real", name: "Billing" }, { id: "w-shared", name: "Helpers" }], pageInfo: { hasMore: false, nextCursor: null } }),
    listProjects: async () => ({ projects: [] }),
    fetchAgent: async (id: string) => { const agent = agents.find(a => a.id === id); return agent ? { agent } : null; },
  } as unknown as Daemon;
  const directory = new DaemonDirectory((async work => work(client)) as typeof withDaemon);
  const seen: string[] = [];
  directory.onAgentsSeen = list => { for (const a of list) seen.push(a.id); };
  const rows = await directory.read();
  assert.deepEqual(rows.agents.map(r => r.agent.id), ["main"], "the labelled helper never lists");
  await directory.agentCreated({ id: "bg" } as never);
  assert.deepEqual((await directory.read()).agents.map(r => r.agent.id), ["main"]);
  assert.deepEqual(seen.sort(), ["bg", "labelled", "main"], "the memo heard each one, helpers included");
  assert.equal(await isWorkspaceRoot(snapshot("labelled", { workspaceId: "w-shared", labels: { [HELPER_LABEL]: "publish-as" } }), async () => null), false, "never a root");
});

test("a helper-only workspace is never Finished: Follow-up doesn't track it, so Home has no row to archive", async t => {
  const tracked = [workspace({ id: "w-real", title: "Billing retries" })];
  const paseo = [{ id: "w-real", name: "Billing retries", project: null, labels: [] }, { id: "w-shared", name: "Publish helpers", project: null, labels: [] }];
  const memo = testStore(HelperWorkspaces, await tempDir(t, "follow-helper-ws-fin-"));
  memo.see([helper("h1", "w-shared", { archivedAt: new Date(clock).toISOString() })]);
  const helpers = memo.hidden([], tracked.map(w => w.id));
  assert.deepEqual(helpers, ["w-shared"]);
  // The Paseo list draws it as a background workspace (client/home-data.ts markHelpers; the worker's lists do the same).
  const facts = new Map(paseo.map(w => [w.id, { labels: [], background: helpers.includes(w.id) }]));
  const model = buildHome({ rows: [], tracked, paseo: paseo as never, now: clock });
  const listed = (show_background: boolean) => arrangeHome(model, { ...DEFAULT_HOME_VIEW, show_background }, id => facts.get(id) as never).sections.flatMap(s => s.items.map(i => i.workspaceId));
  assert.ok(!listed(false).includes("w-shared"), "Show background off (the default): not listed");
  assert.ok(listed(false).includes("w-real"));
  assert.ok(listed(true).includes("w-shared"), "Show background on: listed, the only way to see it");
  // Listed or not, it is never Finished: Follow-up doesn't track it, so no row is ever ready to archive.
  assert.ok(![...model.byKey.values()].some(s => s.workspaceId === "w-shared" && s.readyToArchive), "never ready to archive");
});

test("the client's Paseo list draws what the home feed names as background workspaces", { timeout: 60_000 }, async () => {
  const stores = await bundleStores();
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: clock });
  try {
    stores.clearLastKnown();
    const host = fakeHost(true);
    const rows = [{ id: "w-real", title: "Billing retries" }, { id: "w-shared", title: "Publish helpers" }, { id: "w-bg", title: "Nightly sweep", background: true }];
    const page = async () => ({ entries: rows, pageInfo: { nextCursor: null }, subscription: { release: async () => undefined } });
    const client = { ...host.client, paseo: { agents: { subscribe: () => () => undefined, list: page }, workspaces: { subscribe: () => () => undefined, list: page, ref: () => ({ refresh: async () => null }) } } } as never;
    const end = stores.startLastKnownClient();
    const workspaces = stores.createPaseoWorkspaces(client);
    workspaces.adopt({ subscribe: () => () => undefined, getSnapshot: () => ({ workspaces: rows.map(r => ({ ...r, name: r.title })) }) });
    mock.timers.tick(100); await settle();
    assert.deepEqual(workspaces.all().map(w => w.id).sort(), ["w-bg", "w-real", "w-shared"]);
    const bg = () => workspaces.all().filter(w => w.background).map(w => w.id).sort();
    assert.deepEqual(bg(), ["w-bg"]);
    workspaces.markHelpers(["w-shared"]);
    mock.timers.tick(100); await settle();
    assert.equal(workspaces.all().length, 3, "still there, for Show background");
    assert.deepEqual(bg(), ["w-bg", "w-shared"], "the helper-only workspace is a background row on every list");
    assert.equal(workspaces.get("w-shared")?.background, true);
    workspaces.markHelpers([]);
    mock.timers.tick(100); await settle();
    assert.deepEqual(bg(), ["w-bg"], "an older worker (no list) marks nothing");
    await workspaces.stop(); end();
  } finally { mock.timers.reset(); }
});
