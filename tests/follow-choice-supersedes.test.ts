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
  assert.match(await activation, /turned off/, "the older activation stands down");
  const after = await store.snapshot();
  assert.equal(after.workspaces[0]!.enable_tracking, false, "still not followed");
  assert.deepEqual(after.workspaceOptOuts, ["workspace"], "and still opted out");
  await store.close(1000);
});
