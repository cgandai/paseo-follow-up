import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AGENT_ENV, hookEnv } from "./support/hook-env";
import { LEGACY_ENV_PREFIX } from "../shared/legacy";

// hook-tests-start-from-a-clean-env (tests/support/hook-env.ts): a spawned agent hook or stdio bridge gets
// process.env minus every Follow-up and Paseo variable, then the test's own. Fictional data only.

const tests = join(import.meta.dirname);
const sources = [...readdirSync(tests).filter(n => n.endsWith(".ts")).map(n => join(tests, n)), ...readdirSync(join(tests, "support")).filter(n => n.endsWith(".ts")).map(n => join(tests, "support", n))];

test("hook-env guard: no test spawns the agent hook or the bridge with process.env spread in", () => {
  const offenders: string[] = [];
  for (const file of sources) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      if (!/spawn(?:Sync)?\(/.test(line) || !/agent-hook\.mjs|mcp\.mjs|"hook"|"bridge"/.test(line)) return;
      if (/\.\.\.process\.env\b|env:\s*process\.env\b/.test(line)) offenders.push(`${file.slice(tests.length + 1)}:${i + 1}`);
    });
  }
  assert.deepEqual(offenders, [], `spawn the hook or bridge with env: hookEnv({...}) (tests/support/hook-env.ts), not process.env: ${offenders.join(", ")}`);
});

test("hookEnv drops an agent shell's Follow-up and Paseo variables and keeps the rest", () => {
  const set: Record<string, string> = { FOLLOW_UP_SYSTEM_PROMPT: "an agent's prompt", FOLLOW_UP_BACKGROUND_WORK: "1", FOLLOW_UP_HOOK_IMPORT: "1", PASEO_AGENT_ID: "agent-z9", PASEO_HOME: "/fixture/paseo", HOOK_ENV_KEEP: "kept" };
  set[`${LEGACY_ENV_PREFIX}BRIEF`] = "claude";
  const saved = Object.fromEntries(Object.keys(set).map(k => [k, process.env[k]]));
  Object.assign(process.env, set);
  try {
    const env = hookEnv({ PASEO_AGENT_ID: "a1", FOLLOW_UP_BRIEF: "claude" });
    assert.deepEqual(Object.keys(env).filter(k => AGENT_ENV.test(k)).sort(), ["FOLLOW_UP_BRIEF", "PASEO_AGENT_ID"]);
    assert.equal(env.PASEO_AGENT_ID, "a1");
    assert.equal(env.HOOK_ENV_KEEP, "kept");
    assert.equal(env.PATH, process.env.PATH);
  } finally { for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});
