import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as agentText from "../shared/agent-text.mjs";
import { overseerTools, toolList } from "../server/mcp.mjs";
import { WAIT_TOOLS } from "../server/wait";
import { FIRST_TURN_HOLD_ENV, FIRST_TURN_HOLD_MS, holdFirstTurnForTools } from "../shared/tools-at-first-turn";

/**
 * Invariant `tools-are-there-on-the-first-turn`. Claude Code connects MCP servers without blocking and starts
 * an SDK session's first turn before Paseo's MCP (which serves follow_* and wait_*) is up; ToolSearch then finds none
 * of them and the agent does the work without them (check-wait --cases adoption on 2.1.220, 2026-12-17, an intermittent race: "No matching
 * deferred tools found", plain Bash, then needs_you kind=done). Follow-up holds the first turn with Claude Code's own
 * setting on every Claude Code session it attaches tools to. The live side: scripts/check-wait.mjs asserts the env
 * and the adoption case runs on the installed CLI.
 */

const none = { tools: [] as string[], stdio: false };
const native = { tools: ["follow_needs_you", "wait_prepare_job"], stdio: false };

test("tools-are-there-on-the-first-turn: a Claude Code session with Follow-up's tools holds its first turn for them", () => {
  assert.equal(holdFirstTurnForTools("claude", { A: "1" }, native)?.[FIRST_TURN_HOLD_ENV], String(FIRST_TURN_HOLD_MS));
  assert.equal(holdFirstTurnForTools("claude", {}, { tools: [], stdio: true })?.[FIRST_TURN_HOLD_ENV], String(FIRST_TURN_HOLD_MS), "the stdio bridge is an MCP server too");
  assert.equal(holdFirstTurnForTools("acme-claude-custom", {}, native)?.[FIRST_TURN_HOLD_ENV], undefined, "an unknown provider id is not Claude Code");
  assert.ok(FIRST_TURN_HOLD_MS >= 5000 && FIRST_TURN_HOLD_MS <= 15000, "long enough for a local server, short enough for a slow one elsewhere");
});

test("tools-are-there-on-the-first-turn: other providers, sessions without tools and a value already set are left alone", () => {
  assert.deepEqual(holdFirstTurnForTools("codex", { A: "1" }, native), { A: "1" });
  assert.deepEqual(holdFirstTurnForTools("opencode", {}, native), {});
  assert.deepEqual(holdFirstTurnForTools("claude", { A: "1" }, none), { A: "1" }, "no tools of Follow-up's: nothing to wait for");
  assert.deepEqual(holdFirstTurnForTools("claude", { [FIRST_TURN_HOLD_ENV]: "0" }, native), { [FIRST_TURN_HOLD_ENV]: "0" }, "the session's own value wins");
  assert.deepEqual(holdFirstTurnForTools("claude", {}, native, { [FIRST_TURN_HOLD_ENV]: "2500" }), {}, "so does the daemon's");
});

test("tools-are-there-on-the-first-turn: every session Follow-up opens goes through the hold, after its tools are attached", async () => {
  const source = await readFile(new URL("../index.server.ts", import.meta.url), "utf8");
  const wrap = source.slice(source.indexOf("const withWait = "), source.indexOf("const turnStarts = "));
  assert.ok(wrap.length > 0, "the session-open wrapper exists");
  const hold = wrap.indexOf("holdFirstTurnForTools(opened.provider, opened.env, { tools: ours, stdio }");
  assert.ok(hold > wrap.indexOf("const ours = "), "the hold reads the tools Follow-up attached");
  assert.ok(hold < wrap.indexOf("return withoutCapabilities("), "and the returned request carries it");
  assert.match(wrap, /withSystemPrompt\(\{ \.\.\.held,/);
  assert.match(wrap, /\{ \.\.\.providerEnv, \.\.\.process\.env \}/, "a value in Paseo's provider settings wins over the default");
});

/**
 * The names half of the class: every tool name Follow-up's text tells an agent to call resolves to a tool the session
 * has. Claude Code's ToolSearch resolves a bare name to the deferred `mcp__<server>__<name>` once that server is up, so
 * a name resolves when it is the exact tool name or the suffix after `mcp__paseo__`.
 */
const roles = [[false, false, true, false, true], [false, true, true, false, true], [false, false, true, true, true], [true, false, false, false, false]] as const;
const sessionTools = new Set([...roles.flatMap(r => toolList(...r)), ...overseerTools].map(t => `mcp__paseo__follow_${t[0]}`).concat(WAIT_TOOLS.map(n => `mcp__paseo__${n}`)));
const resolves = (name: string) => [...sessionTools].some(tool => tool === name || tool.endsWith(`__${name}`));

test("tools-are-there-on-the-first-turn: every tool name in Follow-up's agent text resolves to a session tool", () => {
  const texts = Object.entries(agentText).filter((e): e is [string, string] => typeof e[1] === "string");
  assert.ok(texts.length > 20, "the text module's strings are read");
  const named = new Set<string>();
  for (const [key, text] of texts) {
    const native = agentText.named(text, true);
    for (const m of native.matchAll(/(?<![\w])((?:follow|wait)_[a-z_]+)(?![\w])/g)) {
      named.add(m[1]!);
      assert.ok(resolves(m[1]!), `${key} tells agents to call ${m[1]}, which no session has`);
    }
  }
  for (const name of ["follow_needs_you", "follow_wait_for_checks", "wait_prepare_job", "wait_for_job"]) assert.ok(named.has(name), `${name} is checked`);
  assert.equal(resolves("wait_prepare_job"), true, "a bare name resolves once the server is up");
  assert.equal(resolves("wait_prepare"), false);
});

test("tools-are-there-on-the-first-turn: on any Claude Code, Wait's text retries a search that found no Wait tool once", () => {
  // The backstop for versions without the capped hold (before 2.1.300, the ones that speak Paseo 0.15's MCP).
  assert.match(agentText.waitInstruction, /If a Wait tool isn't found, retry that search once after a few seconds\./);
});
