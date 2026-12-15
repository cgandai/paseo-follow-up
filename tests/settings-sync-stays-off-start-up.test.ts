// settings-sync-stays-off-start-up (invariant 481, #805): test:scale's cold-start peak is the worker's tightest
// budget, and settings sync only matters with two hosts. So importing its modules builds no zod schema (lazySchema),
// constructing SettingsSync reads nothing, and the worker never observes at start: the app's first read or write
// observes first, an RPC that may change a setting observes 500 ms later, and with two hosts the minute's beat does.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { builtSchemas } from "../shared/lazy-schema";
import "../shared/contracts";
import "../shared/settings-sync";
import { SettingsSync, type SyncAdapter } from "../server/settings-sync";
import { tempDir } from "./support/store-temp-dir";

test("settings-sync-stays-off-start-up: importing the sync's modules builds no schema", () => {
  assert.equal(builtSchemas(), 0, "a top-level z.object in shared/settings-sync.ts, server/settings-sync.ts or its contracts: wrap it in lazySchema");
});

test("settings-sync-stays-off-start-up: SettingsSync reads no store until the app asks", async t => {
  const dir = await tempDir(t, "settings-sync-start-");
  let reads = 0;
  const adapter: SyncAdapter = { store: "display", families: ["display"], read: async () => { reads++; return { "display.home_sort": "recent" }; }, write: async () => [] } as unknown as SyncAdapter;
  const sync = new SettingsSync({ directory: dir, adapters: [adapter], here: () => "dev-box", tracked: async () => 0 });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(reads, 0, "constructing it reads nothing");
  const view = await sync.view();
  assert.ok(reads > 0 && view.fields["display.home_sort"], "the app's first read observes, then answers");
  await sync.flush();
});

test("settings-sync-stays-off-start-up: the worker never observes at start", async () => {
  const src = await readFile(new URL("../index.server.ts", import.meta.url), "utf8");
  const calls = [...src.matchAll(/settingsSync\.observe\(\)/g)].map(m => src.slice(src.lastIndexOf("\n", m.index) + 1, src.indexOf("\n", m.index)));
  assert.ok(calls.length >= 2, "the touched debounce and the minute's beat observe");
  for (const line of calls) assert.match(line, /setTimeout|setInterval/, `only a timer observes, never start-up: ${line.trim().slice(0, 140)}`);
  assert.match(calls.find(l => /setInterval/.test(l)) ?? "", /fleet\.multiHost\(\)/, "the minute's beat runs only with two hosts");
});
