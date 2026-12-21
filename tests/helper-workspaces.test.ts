import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { HELPER_LABEL, helperOnlyWorkspaces, isHelperAgent, seeAgent, type HelperMemo } from "../shared/helper-workspaces";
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
 * A workspace with one real agent is listed. Fixtures: invented ids and titles only.
 */

const snapshot = (id: string, patch: Partial<Agent> = {}): Agent => ({ id, workspaceId: "w-shared", provider: "claude", cwd: "/fixture", createdAt: "2026-12-21T00:00:00Z", status: "idle", labels: {}, lastUserMessageAt: null, pendingPermissions: [], ...patch });
const helper = (id: string, workspaceId: string, patch: Partial<Agent> = {}) => snapshot(id, { workspaceId, background: true, labels: { [HELPER_LABEL]: "publish-as", "paseo.parent-agent-id": "caller" }, ...patch });
const real = (id: string, workspaceId: string, patch: Partial<Agent> = {}) => snapshot(id, { workspaceId, ...patch });

test("a helper is the background flag, or the helper label with any value", () => {
  assert.equal(isHelperAgent({ background: true }), true);
  assert.equal(isHelperAgent({ labels: { [HELPER_LABEL]: "publish-as" } }), true);
  assert.equal(isHelperAgent({ labels: { [HELPER_LABEL]: "" } }), true, "any value");
  assert.equal(isHelperAgent({ labels: { [HELPER_LABEL]: "x" }, background: false }), true, "the label alone");
  for (const a of [{}, { background: false }, { labels: { "paseo.parent-agent-id": "caller" } }, null, undefined]) assert.equal(isHelperAgent(a), false, JSON.stringify(a));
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
  const hidden = memo.hidden([], tracked.map(w => w.id));
  assert.deepEqual(hidden, ["w-shared"]);
  // The worker's lists (finishModel, the Assistant's) drop it before Home's model, as the client's Paseo list does.
  const model = buildHome({ rows: [], tracked, paseo: paseo.filter(w => !hidden.includes(w.id)) as never, now: clock });
  const all = [...model.byKey.values()];
  assert.ok(!all.some(s => s.workspaceId === "w-shared"), "no row, so no Quiet row, count or search hit");
  assert.ok(!all.some(s => s.workspaceId === "w-shared" && s.readyToArchive), "never ready to archive");
  // Show background on: still hidden (helper-only isn't the background filter).
  const shown = arrangeHome(model, { ...DEFAULT_HOME_VIEW, show_background: true }, () => undefined);
  assert.ok(!shown.sections.some(s => s.items.some(i => i.workspaceId === "w-shared")));
});

test("the client's Paseo list leaves out what the home feed names, and a Paseo background workspace still shows", { timeout: 60_000 }, async () => {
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
    workspaces.hide(["w-shared"]);
    mock.timers.tick(100); await settle();
    assert.deepEqual(workspaces.all().map(w => w.id).sort(), ["w-bg", "w-real"], "the helper-only workspace leaves every list");
    assert.equal(workspaces.get("w-shared"), undefined);
    assert.equal(workspaces.all().find(w => w.id === "w-bg")?.background, true, "a background workspace stays for Show background");
    workspaces.hide([]);
    mock.timers.tick(100); await settle();
    assert.equal(workspaces.all().length, 3, "an older worker (no list) hides nothing");
    await workspaces.stop(); end();
  } finally { mock.timers.reset(); }
});
