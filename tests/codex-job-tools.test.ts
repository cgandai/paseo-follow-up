import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { AiJobs, codexRunner } from "../server/ai-jobs";
import { listedFeatures, offeredTools, plainCatalog } from "../server/codex-tools";
import { tempDir } from "./support/store-temp-dir";

/**
 * a-codex-job-is-offered-no-tools: a stand-in Codex that sends a real HTTP request to the provider it is given, offering
 * `web_search` until the settings turn it off, and whatever else a case adds. The real CLIs are checked by
 * scripts/check-job-tools.mjs (test:install).
 */
type Stub = { version?: string; features?: string[]; tools?: unknown[]; input?: unknown[]; chatgptTools?: unknown[]; unknownSetting?: string; silent?: boolean; garbage?: boolean };
const STUB = `#!${process.execPath}
const fs = require("node:fs"), path = require("node:path");
const s = JSON.parse(fs.readFileSync(path.join(__dirname, "stub.json"), "utf8")), a = process.argv.slice(2);
const log = row => fs.appendFileSync(path.join(__dirname, "log"), JSON.stringify(row) + "\\n");
if (a[0] === "--version") console.log("codex-cli " + (s.version ?? "0.500.0"));
else if (a[0] === "features") console.log((s.features ?? ["shell_tool", "goals"]).map(f => f + "   stable   true").join("\\n"));
else if (a[0] === "debug") console.log(JSON.stringify({ models: [{ slug: "example-large", tool_mode: "code", apply_patch_tool_type: "freeform" }, { slug: "example-small" }] }));
else (async () => {
  const stdin = fs.readFileSync(0, "utf8"), all = a.join("\\n");
  const chatgpt = fs.existsSync(path.join(process.env.CODEX_HOME ?? "/nowhere", "auth.json"));
  const base = /base_url="?(http:[^",}]+\\/v1)/.exec(all)?.[1];
  log({ args: a, stdin, chatgpt, check: !!base });
  if (s.unknownSetting && all.includes(s.unknownSetting + "=")) { console.error("Error: unknown configuration field \`" + s.unknownSetting + "\` for -c/--config."); process.exit(1); }
  if (base && !s.silent) await fetch(base + "/responses", { method: "POST", body: s.garbage ? "{" : JSON.stringify({ model: "m", input: s.input ?? [], tools: [...(all.includes('web_search="disabled"') ? [] : [{ type: "web_search" }]), ...(s.tools ?? []), ...(chatgpt ? s.chatgptTools ?? [] : [])] }) }).then(r => r.text());
  console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: '{"ok":true}' } }));
})();
`;
async function codex(t: TestContext, stub: Stub = {}) {
  const dir = await tempDir(t, "codex-tools-"), command = join(dir, "codex");
  await writeFile(command, STUB, { mode: 0o755 });
  const set = (next: Stub) => writeFile(join(dir, "stub.json"), JSON.stringify(next));
  await set(stub);
  const jobs = new AiJobs({ runner: codexRunner(command, [], { CODEX_HOME: dir }) });
  const log = async () => (await readFile(join(dir, "log"), "utf8").catch(() => "")).split("\n").filter(Boolean).map(line => JSON.parse(line) as { args: string[]; stdin: string; chatgpt: boolean; check: boolean });
  return { set, log, run: () => jobs.run({ name: "t", provider: "codex", model: "example-large", outside: true, prompt: "SOMEONE ELSE'S WORDS", schema: z.object({ ok: z.boolean() }) }) };
}

test("a Codex job runs with its tools off, once both logins were seen to offer none, and the checks never carry its text", async t => {
  const c = await codex(t);
  assert.equal((await c.run()).ok, true);
  const rows = await c.log(), checks = rows.filter(r => r.check), job = rows.filter(r => !r.check);
  assert.deepEqual(checks.map(r => r.chatgpt).sort(), [false, true]);
  assert.ok(checks.every(r => !r.stdin.includes("SOMEONE")));
  assert.equal(job.length, 1); assert.ok(job[0]!.stdin.includes("SOMEONE ELSE'S WORDS"));
  for (const r of rows) {
    assert.ok(r.args.includes(`web_search="disabled"`)); assert.ok(r.args.some(a => a.startsWith("model_catalog_json=")));
    assert.ok(r.args.includes("goals"), "a feature this Codex lists is turned off");
    assert.ok(!r.args.includes("computer_use"), "one it doesn't list is not named: a newer Codex refuses it");
  }
  assert.equal((await c.run()).ok, true);
  assert.equal((await c.log()).filter(r => r.check).length, 2, "the answer is kept: the second job checks nothing");
});

for (const [name, stub, says] of [
  ["a tool a new version adds", { tools: [{ type: "function", name: "new_tool" }] }, /Codex 0\.500\.0 still gives a job tools \(new_tool\)/],
  ["a tool sent inside the input", { input: [{ type: "additional_tools", tools: [{ type: "namespace", name: "functions", tools: [{ type: "custom", name: "exec" }] }] }] }, /\(exec\)/],
  ["a tool only a ChatGPT login gets", { chatgptTools: [{ type: "image_gen" }] }, /\(image_gen\)/],
  ["a request it can't read", { garbage: true }, /couldn't check which tools/],
  ["no request at all", { silent: true }, /couldn't check which tools/],
  ["a setting Codex dropped while it still offers the tool", { unknownSetting: "web_search" }, /\(web_search\)/],
] as [string, Stub, RegExp][]) test(`a Codex job is refused before it starts: ${name}`, async t => {
  const c = await codex(t, stub);
  const r = await c.run();
  assert.ok(!r.ok); assert.equal(r.reason, "unguarded"); assert.match(r.error, says); assert.match(r.error, /Settings → Agents\.$/);
  assert.ok((await c.log()).every(row => row.check && !row.stdin.includes("SOMEONE")), "the job itself never started");
});

test("a setting this Codex no longer knows is left out, and an updated Codex is checked again", async t => {
  const c = await codex(t, { unknownSetting: "tools.update_plan.enabled" });
  assert.equal((await c.run()).ok, true);
  assert.ok(!(await c.log()).at(-1)!.args.some(a => a.startsWith("tools.update_plan")));
  await c.set({ version: "0.501.0", tools: [{ name: "new_tool" }] });
  const r = await c.run();
  assert.ok(!r.ok); assert.match(r.error, /Codex 0\.501\.0 still gives/);
});

test("reading Codex: its feature list, its catalog without tools, and what a request offers", () => {
  assert.deepEqual([...listedFeatures("goals   stable   true\nWARNING: x\n\nweb_search_request  deprecated  false")], ["goals", "web_search_request"]);
  const [entry, ...rest] = JSON.parse(plainCatalog(JSON.stringify({ models: [{ slug: "a", tool_mode: "x", multi_agent_version: "v2", context_window: 5 }, { slug: "b" }] }), "a")!).models;
  assert.equal(rest.length, 0); assert.equal(entry.context_window, 5); assert.ok(!("tool_mode" in entry) && !("multi_agent_version" in entry)); assert.equal(entry.shell_type, "disabled");
  assert.equal(JSON.parse(plainCatalog(JSON.stringify({ models: [{ slug: "a" }, { slug: "b" }] }), "unlisted")!).models.length, 2);
  assert.equal(plainCatalog("not json", "a"), null);
  assert.deepEqual(offeredTools({ input: [{ type: "message" }], tools: [] }), []);
  assert.deepEqual(offeredTools({ tools: [{ type: "web_search" }, { type: "function", function: { name: "f" } }], input: [{ tools: [{}] }] }), ["web_search", "f", "unnamed"]);
});
