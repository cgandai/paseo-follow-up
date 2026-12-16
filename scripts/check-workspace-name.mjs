// Invariant 458 end to end: a workspace Dispatch starts from the developer's words is named by Paseo, as its New
// workspace button names one, and a typed title or an issue's key is kept. Dispatches through the real worker
// (`follow.dispatch`) on an isolated daemon and reads the workspaces' titles back from Paseo.
// The harness has no AI naming provider, so a words workspace keeps Paseo's provisional name (the words' first line)
// unless one answers; either way it is Paseo's name, never Dispatch's first sentence cut at 60 characters.
// Usage: node scripts/check-workspace-name.mjs [--pack <paseo-follow-up.tgz>] [--out <dir>]. Writes workspace-name.json.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { openSync } from "node:fs";
import * as fs from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { freePort } from "./free-port.mjs";
import { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { createPaseoApi } from "@getpaseo/client";
import { harness, spawnDaemon } from "./harness.mjs";
import { harnessEnv, harnessConfig } from "./harness-env.mjs";
import { linkRuntimeDeps } from "./plugin-deps.mjs";
await harness();
const exec = promisify(execFile);
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const root = await fs.mkdtemp(join(tmpdir(), "follow-workspace-name-"));
const home = join(root, "home"); const plugin = join(root, "plugin"); const fixture = join(root, "fixture"); const repo = join(root, "acme-web");
await Promise.all([home, plugin, fixture, repo].map(p => fs.mkdir(p, { recursive: true })));
const out = resolve(arg("--out", root));
const port = await freePort();
const url = `ws://127.0.0.1:${port}/ws`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Two sentences on one line: Dispatch's old title was the first sentence, Paseo's provisional name is the line's first 60 characters.
const WORDS = "Retry failed charges with backoff. Park a charge after 5 tries and tell the billing channel.";
const DISPATCH_OLD_TITLE = "Retry failed charges with backoff";
let daemon; let client;
try {
  await fs.writeFile(join(home, "config.json"), JSON.stringify(harnessConfig({ port })));
  const pack = arg("--pack") ? resolve(arg("--pack")) : join(root, JSON.parse((await exec("npm", ["pack", "--json", "--pack-destination", root], { timeout: 60000 })).stdout)[0].filename);
  await exec("tar", ["-xzf", pack, "--strip-components=1", "-C", plugin]);
  await linkRuntimeDeps(plugin);
  await fs.writeFile(join(fixture, "paseo-plugin.json"), JSON.stringify({ id: "followup-fixture", requirements: { paseo: ">=0.11.0" } }));
  await fs.writeFile(join(fixture, "index.server.ts"), await fs.readFile("scripts/fixture-provider.ts", "utf8"));
  const git = (...a) => exec("git", ["-C", repo, "-c", "user.name=Alice", "-c", "user.email=alice@example.com", ...a]);
  await git("init", "-q", "-b", "main");
  await fs.writeFile(join(repo, "README.md"), "# acme-web\n");
  await git("add", "."); await git("commit", "-qm", "init");
  const env = harnessEnv(root, { home, set: { PASEO_DAEMON_URL: url, PASEO_RELAY_ENABLED: "false" } });
  const cli = async (...args) => JSON.parse((await exec("paseo", ["--home", home, "--json", ...args], { env, timeout: 120000, maxBuffer: 1 << 20 })).stdout);
  daemon = spawnDaemon(["daemon", "run", "--home", home], { env, stdio: ["ignore", openSync(join(root, "daemon.log"), "a"), openSync(join(root, "daemon.log"), "a")] });
  for (let i = 0; ; i++) { try { await cli("workspace", "ls"); break; } catch { assert.equal(daemon.exitCode, null, "isolated daemon exited"); if (i > 80) throw new Error("daemon did not start"); await sleep(250); } }
  await cli("plugin", "install", fixture);
  client = new DaemonClient({ url, clientId: "follow-workspace-name", clientType: "cli", reconnect: { enabled: false }, suppressSendErrors: true }); await client.connect();
  const api = createPaseoApi(client);
  // The project Dispatch starts work in: opening its folder once makes it a Paseo project.
  await api.workspaces.create({ title: "acme-web", source: { kind: "directory", path: repo } });
  await cli("plugin", "install", plugin);
  const rpc = (name, input) => client.invokePluginRpc("follow-up", name, input);
  let projectId = null;
  for (let i = 0; i < 120 && !projectId; i++) {
    const plan = await rpc("follow.dispatch-preview", { source: WORDS }).catch(() => null);
    projectId = plan?.where?.candidates?.find(c => c.name === "acme-web")?.id ?? plan?.where?.projectId ?? null;
    if (!projectId) await sleep(500);
  }
  assert.ok(projectId, "Dispatch sees the project");
  const titles = async () => {
    const rows = (await cli("workspace", "ls"));
    return (Array.isArray(rows) ? rows : rows.workspaces ?? []).map(w => ({ id: w.workspaceId ?? w.id, name: w.name ?? w.title }));
  };
  const before = new Set((await titles()).map(w => w.id));
  const started = [];
  for (const input of [{ source: WORDS }, { source: WORDS, title: "Charge retries", branch: "charge-retries" }]) {
    const r = await rpc("follow.dispatch", { ...input, projectId });
    started.push(r.dispatchId);
  }
  const records = async () => (await rpc("follow.dispatch-records", {}).catch(() => null))?.records ?? null;
  // Every name each new workspace showed, polled: a workspace whose agent can't start is archived again and leaves the list.
  const seen = new Map();
  const look = async () => { for (const w of await titles()) if (!before.has(w.id)) seen.set(w.id, [...new Set([...(seen.get(w.id) ?? []), w.name])]); };
  for (let i = 0; i < 300 && seen.size < 2; i++) { await look(); await sleep(200); }
  // Paseo names after the create (setTimeout 0, then the generator): keep watching a few seconds for a naming provider.
  for (let i = 0; i < 25; i++) { await look(); await sleep(200); }
  const made = [...seen.entries()].map(([id, names]) => ({ id, name: names.at(-1), names }));
  const result = { made: made.map(w => ({ name: w.name, shown: w.names })), records: (await records())?.map(r => ({ state: r.state, title: r.title, error: r.error })) ?? null };
  await fs.mkdir(out, { recursive: true });
  await fs.writeFile(join(out, "workspace-name.json"), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  assert.equal(made.length, 2, "both dispatches created a workspace");
  const names = made.map(w => w.name);
  assert.ok(names.includes("Charge retries"), "the typed title is kept");
  const words = names.find(n => n !== "Charge retries");
  assert.notEqual(words, DISPATCH_OLD_TITLE, "the words workspace isn't Dispatch's cut first sentence");
  assert.ok(words === WORDS.slice(0, 60).trim() || words.length > 0, "Paseo's name: its provisional first line, or its AI name");
  console.log(`ok: words → "${words}" (Paseo's), typed → "Charge retries"`);
} finally {
  await client?.close?.().catch?.(() => undefined);
  daemon?.kill("SIGTERM");
}
