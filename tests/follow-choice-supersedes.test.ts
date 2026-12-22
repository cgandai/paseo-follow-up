import { testStore, tempDir } from "./support/store-temp-dir";
import test from "node:test";
import assert from "node:assert/strict";
import { Engine, type Gateway } from "../server/engine";
import { Store } from "../server/store";
import { workspace } from "./fixtures";

/**
 * a-click-draws-in-its-frame (invariant 1143): with Follow no longer disabled while its write is out, a quick
 * Follow → Unfollow must end unfollowed. Follow's activation waits on discovery; an opt-out that lands meanwhile is
 * the later choice, and the activation, resuming, never turns following back on (2026-12-21, review of #1147).
 */
test("a-click-draws-in-its-frame: an opt-out made while Follow's activation waits is the choice that stays", async t => {
  const store = testStore(Store, await tempDir(t, "follow-supersede-"));
  await store.mutate(s => { s.workspaces.push({ ...workspace(), enable_tracking: false }); });
  let release!: () => void; let entered!: () => void;
  const gate = new Promise<void>(r => { release = r; }); const started = new Promise<void>(r => { entered = r; });
  const gateway: Gateway = {
    discover: async () => { entered(); await gate; return [{ id: "workspace", title: "Independent task", mainAgentId: "main-agent", messageAt: null }]; },
    observe: async () => ({ busy: false, reason: null, archived: false }),
    send: async () => { throw new Error("no send expected"); }, label: async () => {},
    prepareRecovery: async () => { throw new Error("no recovery expected"); },
  };
  const engine = new Engine(store, { observe: async () => new Map() }, gateway);
  const activation = engine.activate("workspace").then(() => "activated", (e: Error) => e.message);
  await started;
  // The later click: Unfollow (what set-follow-settings writes for follow: false).
  await store.mutate(s => { s.workspaceOptOuts = [...s.workspaceOptOuts ?? [], "workspace"]; s.workspaces[0]!.enable_tracking = false; });
  release();
  assert.match(await activation, /newer Follow choice/, "the older activation stands down");
  const after = await store.snapshot();
  assert.equal(after.workspaces[0]!.enable_tracking, false, "still not followed");
  assert.deepEqual(after.workspaceOptOuts, ["workspace"], "and still opted out");
  await store.close(1000);
});

// 2026-12-21 review of #1147 (merge head): the choice is the write's, discovery comes after the reply.
import { applyFollowChoices } from "../server/follow-choices";
import { readFileSync } from "node:fs";

function gatedEngine(store: Store) {
  let release!: () => void; let entered!: () => void;
  const gate = new Promise<void>(r => { release = r; }); const started = new Promise<void>(r => { entered = r; });
  const gateway: Gateway = {
    discover: async () => { entered(); await gate; return [{ id: "workspace", title: "Independent task", mainAgentId: "main-agent", messageAt: null }]; },
    observe: async () => ({ busy: false, reason: null, archived: false }),
    send: async () => { throw new Error("no send expected"); }, label: async () => {},
    prepareRecovery: async () => { throw new Error("no recovery expected"); },
  };
  return { engine: new Engine(store, { observe: async () => new Map() }, gateway), release, started };
}

test("a-click-draws-in-its-frame: Follow's write starts tracking with its default Auto-send; an explicit Auto-send and archived rows are kept", () => {
  const state = { version: 1, workspaces: [{ ...workspace(), id: "a", enable_tracking: false, enable_auto_sends: false }, { ...workspace(), id: "b", enable_tracking: false, enable_auto_sends: false }, { ...workspace(), id: "gone", enable_tracking: false, archived: true }], workspaceOptOuts: ["a"] } as never as import("../shared/model").State;
  let n = 0;
  const follows = applyFollowChoices(state, [{ workspaceId: "a", follow: true }, { workspaceId: "b", follow: true, enable_auto_sends: false }, { workspaceId: "gone", follow: true }], 1, () => ++n);
  const [a, b, gone] = state.workspaces;
  assert.equal(a!.enable_tracking, true, "the reply already says followed"); assert.equal(a!.enable_auto_sends, true, "with the default Auto-send (on)");
  assert.deepEqual(state.workspaceOptOuts, []);
  assert.equal(b!.enable_tracking, true); assert.equal(b!.enable_auto_sends, false, "an explicit Auto-send in the same change wins over the default");
  assert.equal(gone!.enable_tracking, false, "an archived row the write skipped is left alone");
  assert.deepEqual(follows.map(f => f.workspaceId), ["a", "b"], "and only what the write applied activates");
  assert.throws(() => applyFollowChoices(state, [{ workspaceId: "gone", follow: true }], 1, () => ++n), /no longer available/);
});

test("a-click-draws-in-its-frame: an Unfollow made before a batched Follow's activation starts still wins", async t => {
  const store = testStore(Store, await tempDir(t, "follow-supersede-"));
  await store.mutate(s => { s.workspaces.push({ ...workspace(), enable_tracking: false }); });
  const { engine, release } = gatedEngine(store); release();
  let follow!: number;
  await store.mutate(s => { follow = applyFollowChoices(s, [{ workspaceId: "workspace", follow: true }], 1, id => engine.chooseFollow(id))[0]!.choice; });
  // The newer request (Unfollow) commits before this workspace's turn in the background loop comes.
  await store.mutate(s => { applyFollowChoices(s, [{ workspaceId: "workspace", follow: false }], 2, id => engine.chooseFollow(id)); });
  await assert.rejects(engine.activate("workspace", { choice: follow }), /newer Follow choice/);
  const after = await store.snapshot();
  assert.equal(after.workspaces[0]!.enable_tracking, false); assert.deepEqual(after.workspaceOptOuts, ["workspace"]);
  await store.close(1000);
});

test("a-click-draws-in-its-frame: an Auto-send choice made while Follow's discovery runs stays", async t => {
  const store = testStore(Store, await tempDir(t, "follow-supersede-"));
  await store.mutate(s => { s.workspaces.push({ ...workspace(), enable_tracking: false, enable_auto_sends: false }); });
  const { engine, release, started } = gatedEngine(store);
  let follow!: number;
  await store.mutate(s => { follow = applyFollowChoices(s, [{ workspaceId: "workspace", follow: true }], 1, id => engine.chooseFollow(id))[0]!.choice; });
  assert.equal((await store.snapshot()).workspaces[0]!.enable_auto_sends, true, "the default came with the Follow write");
  const activation = engine.activate("workspace", { choice: follow });
  await started;
  await store.mutate(s => { applyFollowChoices(s, [{ workspaceId: "workspace", enable_auto_sends: false }], 2, id => engine.chooseFollow(id)); });
  release(); await activation;
  const w = (await store.snapshot()).workspaces[0]!;
  assert.equal(w.enable_tracking, true); assert.equal(w.enable_auto_sends, false, "discovery never applies the default over the later choice");
  await store.close(1000);
});

test("a-click-draws-in-its-frame: set-follow-settings replies before any discovery", () => {
  const source = readFileSync(new URL("../index.server.ts", import.meta.url), "utf8");
  const handler = source.slice(source.indexOf("handle(rpc.setFollowSettingsRpc"), source.indexOf("return followSettings();", source.indexOf("handle(rpc.setFollowSettingsRpc")));
  assert.match(handler, /follows = applyFollowChoices\(/, "the choices are the write's");
  assert.doesNotMatch(handler, /await engine\.activate\([^)]*\)\.catch\(\(\) => store\.mutate/, "no awaited activation loop with a fallback before the reply");
  assert.match(handler, /void \(async \(\) => \{\s*for \(const \{ workspaceId, choice \} of follows\) await engine\.activate\(workspaceId, \{ choice \}\)/, "activation runs after the reply, over the applied choices");
});
