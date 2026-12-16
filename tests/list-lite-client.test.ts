// a-list-carries-live-work on the client: the Activity page's log (follow.log, or the store's own copy from an older
// worker) and two hosts in one fleet, one on a lite worker and one on an older worker that sends whole lists. Every name
// and number is invented.
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { listEntry, listForm, type ListWorkspace } from "../shared/list";
import { boundHistory } from "../shared/history";
import { buildHome, followUpLog, prChip } from "../shared/home";
import { FLEET_CONTRACT } from "../shared/sidebar-hosts";
import type { Workspace } from "../shared/model";
import { bigHistory } from "./support/big-history";
import { pr, snapshot, workspace } from "./fixtures";
import { bundleStores, fakeHost, settle } from "./client-stores";

register("./support/native/hooks.mjs", import.meta.url);
const { createFleetSources } = await import("../client/fleet");

const T0 = Date.parse("2026-01-01T10:00:00Z");
const SINCE = T0 - 86_400_000;
/** A workspace with a settled history: 40 completed repair messages and a stack of merged PRs. */
const busy = (id: string, title: string): Workspace => {
  const w = bigHistory({ questions: 12, batches: 40, open: 1 });
  const merged = (n: number, parent: string | null) => pr({ key: `example/app#${n}`, number: n, stack: "ledger", parent, snapshot: snapshot({ state: "MERGED", url: `https://github.com/example/app/pull/${n}`, title: `Ledger change ${n}` }) });
  return { ...w, id, title, mainAgentId: `agent-${id}`, prs: [merged(101, null), merged(102, "example/app#101"), merged(103, "example/app#102"), merged(90, null)] };
};
const whole = (w: Workspace) => listForm(boundHistory(w)) as ListWorkspace;

test("a-list-carries-live-work: the store reads the Activity log from follow.log, and from its own copy on an older worker", { timeout: 60_000 }, async () => {
  const stores = await bundleStores();
  const w = busy("wks_lantern", "Lantern repair");
  const lines = followUpLog([boundHistory(w)], SINCE);
  assert.ok(lines.length > 20, "the fixture has a log");
  // A lite worker: the list has no settled batches, and follow.log answers from the stored workspace.
  const lite = fakeHost(true, { "follow.log": { lines, more: false, error: null } });
  const a = stores.createLiveStore(lite.client as never) as unknown as { stop(): void; log(since: number): Promise<unknown[]> };
  // An older worker: no follow.log, and its whole list carries every batch.
  const old = fakeHost(true);
  const rpc = old.client.rpc as (c: { name: string }, i: unknown) => Promise<unknown>;
  old.client.rpc = async (c: { name: string }, i: unknown) => { if (c.name === "follow.log") throw new Error("Unknown plugin RPC follow.log"); return rpc(c, i); };
  const b = stores.createLiveStore(old.client as never) as unknown as { stop(): void; all(): unknown[]; log(since: number): Promise<unknown[]> };
  try {
    await settle();
    lite.push("follow.workspaces-feed", { revision: 1, full: true, workspaces: [listEntry(w)], removed: [], error: null });
    old.push("follow.workspaces-feed", { full: true, workspaces: [whole(w)], removed: [], error: null });
    await settle();
    assert.deepEqual(await a.log(SINCE), lines, "follow.log's lines");
    assert.ok(followUpLog([listEntry(w) as ListWorkspace], SINCE).length < lines.length, "the lite list alone holds only some of them");
    assert.equal(b.all().length, 1);
    assert.deepEqual(await b.log(SINCE), lines, "the older worker's whole list gives the same lines");
  } finally { a.stop(); b.stop(); }
});

type Lite = { id: string; name: string; project: string | null; activityAt: string | null };
function copy(key: string, hostId: string, entries: ListWorkspace[], log?: (since: number) => Promise<unknown[]>) {
  const store = { subscribe: () => () => undefined, version: () => 0 };
  const ws: Lite[] = entries.map(e => ({ id: e.id, name: e.title, project: "acme", activityAt: null }));
  const live = { ...store, all: () => entries, archived: () => [], get: (id: string) => entries.find(e => e.id === id), refresh() {}, nudge() {}, resync() {}, revisionOf: () => undefined, ...(log ? { log } : {}) };
  const sources = {
    paseo: { ...store, all: () => ws, get: (id: string) => ws.find(w => w.id === id), stop: async () => undefined },
    live,
    inbox: { ...store, enabled: () => true, rows: () => [], subagents: () => ({}), overseer: () => null },
    extras: { ...store, context: () => [], agentActivity: () => null, questionAction: async () => ({}), askContext: async () => ({}) },
  };
  return { key, contract: FLEET_CONTRACT, hostId, label: hostId, online: true, sources: sources as never, rpc: (async () => ({})) as never, paseo: {} as never, openView() {}, dockSide() {} };
}

test("a-list-carries-live-work: two hosts, a lite worker and an older one, draw one Home and one Activity log", async () => {
  const alphaWs = [busy("wks_a1", "Lantern repair"), { ...workspace({ id: "wks_a2", title: "Harbor map", mainAgentId: "agent-a2" }) }];
  const betaWs = [busy("wks_b1", "Orchard survey")];
  const alphaLines = followUpLog(alphaWs.map(w => boundHistory(w)), SINCE);
  // alpha runs this version (lite list, follow.log); beta an older Follow-up (whole list, no log()).
  const alpha = copy("copy-alpha", "srv-alpha", alphaWs.map(w => listEntry(w) as ListWorkspace), async () => alphaLines);
  const beta = copy("copy-beta", "srv-beta", betaWs.map(whole));
  const hosts = [{ serverId: "srv-alpha", label: "dev-box", status: "online" }, { serverId: "srv-beta", label: "build-box", status: "online" }];
  const fleet = createFleetSources(alpha as never, [alpha, beta] as never, hosts as never, []);
  const now = T0 + 60_000;
  const draw = (es: readonly ListWorkspace[]) => JSON.parse(JSON.stringify(buildHome({ rows: [], tracked: es as ListWorkspace[], paseo: es.map(e => ({ id: e.id, name: e.title })) as never, now }), (_k, v) => v instanceof Map ? [...v.entries()] : v));
  const everyWhole = [...alphaWs, ...betaWs].map(whole);
  assert.deepEqual(draw(fleet.live.all() as ListWorkspace[]), draw(everyWhole), "the fleet's Home is the one whole lists draw");
  for (const w of everyWhole) assert.deepEqual(prChip(fleet.live.get(w.id) as ListWorkspace), prChip(w), `${w.id}: its chip`);
  const merged = await (fleet.live as unknown as { log(since: number): Promise<{ key: string; workspaceId: string }[]> }).log(SINCE);
  const expected = followUpLog([...alphaWs, ...betaWs].map(w => boundHistory(w)), SINCE);
  assert.deepEqual(merged.map(l => l.key), expected.map(l => l.key), "both hosts' lines, newest first");
  assert.ok(merged.some(l => l.workspaceId === "wks_b1") && merged.some(l => l.workspaceId === "wks_a1"));
});
