import test from "node:test";
import assert from "node:assert/strict";
import { PART_TOOLS, sessionToolsFor, turnEndDecision, turnEndMessage, type TurnEndFacts } from "../shared/turn-checks.mjs";
import { attachableTools } from "../server/native-tools";
import { tools as coreTools, actionTools, lookupTools } from "../server/mcp.mjs";
import { turnEndCheck, type TurnEndInput } from "../server/turn-end";
import { openFlags, restartNotice, sessionToolsRecord } from "../server/session-tools";
// @ts-expect-error plain JS hook, generated into hook-source.ts
import { stopDecision } from "../server/agent-hook.mjs";

/**
 * Invariant 921, checks-ask-only-for-tools-the-session-has. A session's Follow-up tools are fixed when it opens; its
 * role can change mid-session. 2026-12-16 (#854): a root agent opened as a contributor (no needs_you attached), was
 * made main mid-session, and the turn-end check of an event provider asked it to call follow_needs_you, a tool it
 * didn't have: the agent stopped and the inbox showed "It didn't say what it needs from you".
 */

const NOW = 10_000;
const developerTurn = [{ type: "user_message", text: "Fix the export, please." }, { type: "tool_call", name: "edit", callId: "c1" }];

/** The issue's session: a root contributor while the inbox is on, opened the way session_open opens it. */
function contributorSession(promotable: boolean) {
  // Before the fix session_open passed brief=null for a contributor: no needs_you in its tools.
  return openFlags({ recovery: false, root: true, overseer: false, inbox: promotable, mainBrief: false });
}

test("#854: a contributor made main mid-session is never asked for a tool its session lacks", () => {
  // An event provider (no Stop hook): the turn-end check is a queued message.
  const record = sessionToolsRecord(contributorSession(false), true);
  const has = sessionToolsFor(record, "main");
  assert.ok(has && !has.includes("needs_you"), "the session opened without needs_you");
  const input: TurnEndInput = { provider: "opencode", entry: { role: "main", workspaceId: "w1" }, items: developerTurn, startedAt: 1000,
    syncedAt: null, needsYouAt: null, nudge: true, receipt: {}, now: NOW, tools: has };
  const text = turnEndCheck(input).text ?? "";
  assert.doesNotMatch(text, /needs_you/, "the check asks for no needs_you the session can't call");
  assert.match(text, /sync_workspace/, "and still asks for what it can call");
});

test("#854: a root contributor's session gets needs_you attached, so a promotion needs no new session", () => {
  const attached = attachableTools(contributorSession(true)).map(t => t[0]);
  assert.ok(attached.includes("needs_you"));
  const record = sessionToolsRecord(contributorSession(true), true);
  assert.ok(sessionToolsFor(record, "main")!.includes("needs_you"), "callable once it is main");
  assert.ok(!sessionToolsFor(record, "contributor")!.includes("needs_you"), "never while it is a contributor");
  // The Stop hook agrees: a hooked provider's promoted contributor (no FOLLOW_UP_BRIEF) is nudged by neither.
  const brief = { enable_inbox: true, enable_brief_nudge: true, pending: [] };
  const hook = stopDecision({ workspace: { id: "w1" }, contributor: false, root: true, brief, agentId: "a1", turn: { startedAt: 1000, dirtyAt: 1500, workAt: 1500, stopped: false },
    synced: null, called: null, due: [], receipt: {}, now: NOW, tools: sessionToolsFor(sessionToolsRecord(contributorSession(false), true), "main") });
  assert.equal(hook.nudge, false);
});

test("#854: a role change that lists tools the session lacks says so plainly", () => {
  const record = sessionToolsRecord(contributorSession(false), true);
  const line = restartNotice(record, { role: "main", inbox: true }) ?? "";
  assert.match(line, /doesn't have follow_needs_you/);
  assert.match(line, /next session/);
  assert.equal(restartNotice(sessionToolsRecord(contributorSession(true), true), { role: "main", inbox: true }), null, "nothing to say when it has them");
  assert.equal(restartNotice(null, { role: "main", inbox: true }), null, "unrecorded: nothing claimed");
});

test("class guard: every turn-end part that names a Follow-up tool is gated on that tool", () => {
  const facts: TurnEndFacts = { trigger: "hook", role: "main", root: true, nudgeOn: true, changed: true, synced: false, needsYouCalled: false, askedElsewhere: false, now: NOW,
    due: [{ id: "T1", key: "w1:T1", revision: 1, dueAt: "1970-01-01T00:00:00Z", line: "T1 the export" }], receipt: {}, stillOpen: ["Q1", "card"] };
  const names = [...coreTools, ...actionTools, ...lookupTools].map(t => t[0] as string);
  const named = (text: string) => names.filter(n => new RegExp(`\\b${n}\\b`).test(text));
  const full = turnEndMessage(turnEndDecision(facts), false);
  const asked = named(full);
  assert.ok(asked.length >= 4, `every part is due in this fixture: ${asked.join(", ")}`);
  // A part that names a tool has its tool in PART_TOOLS: a new part can't name one without being gated.
  for (const n of asked) assert.ok(Object.values(PART_TOOLS).includes(n), `${n} is named by a turn-end part but isn't in PART_TOOLS`);
  // Take each tool away in turn: no message names it, for either trigger.
  for (const missing of Object.values(PART_TOOLS)) {
    const tools = names.filter(n => n !== missing);
    for (const trigger of ["hook", "event"] as const) {
      const text = turnEndMessage(turnEndDecision({ ...facts, trigger, developerTurn: true, tools }), false);
      assert.ok(!named(text).includes(missing), `${trigger}: asked for ${missing} without it`);
    }
  }
  // Not recorded (a session opened before this rule): the role decides, as before.
  assert.equal(turnEndDecision({ ...facts, tools: null }).nudge, true);
});

test("class guard: what each role can call is a subset of what the session has, for every way a session opens", () => {
  for (const recovery of [false, true]) for (const root of [false, true]) for (const inbox of [false, true]) for (const mainBrief of [false, true]) for (const native of [false, true]) {
    const flags = openFlags({ recovery, root, overseer: false, inbox, mainBrief });
    const record = sessionToolsRecord(flags, native);
    const attached = new Set(attachableTools(flags).map(t => t[0]));
    for (const role of ["main", "contributor", "recovery", null] as const) {
      const can = sessionToolsFor(record, role) ?? [];
      if (native) for (const n of can) assert.ok(attached.has(n) || attached.has("run_action"), `${n} callable but not attached`);
    }
  }
  // Paseo's tool policy: a blocked tool is never in the record.
  const blocked = sessionToolsRecord(openFlags({ recovery: false, root: true, overseer: false, inbox: true, mainBrief: true }), true, ["follow_needs_you"]);
  assert.ok(!sessionToolsFor(blocked, "main")!.includes("needs_you"));
  assert.deepEqual(sessionToolsFor(sessionToolsRecord(openFlags({ recovery: false, root: true, overseer: false, inbox: true, mainBrief: true }), true, "all"), "main"), []);
});

test("a session's tool record goes when its agent does: native-<agent>.json and tools-<agent>.json are swept", async () => {
  const { mkdtemp, writeFile, readdir, utimes, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { sweepSessionFiles, SESSION_FILE_TTL_MS } = await import("../server/session-tools");
  const dir = await mkdtemp(join(tmpdir(), "fu-session-files-"));
  try {
    const now = Date.now();
    const old = (now - SESSION_FILE_TTL_MS - 60_000) / 1000;
    const files = ["native-gone.json", "tools-gone.json", "native-live.json", "tools-live.json", "tools-fresh.json", "sync-gone.json", "task-nudges-w1.json"];
    for (const f of files) { await writeFile(join(dir, f), "{}"); if (f !== "tools-fresh.json") await utimes(join(dir, f), old, old); }
    // "live" is listed; "gone" isn't (archived or deleted); "fresh" isn't listed yet but its file is new (a first session).
    const removed = await sweepSessionFiles(dir, new Set(["live"]), now);
    assert.deepEqual(removed.sort(), ["native-gone.json", "tools-gone.json"]);
    assert.deepEqual((await readdir(dir)).sort(), ["native-live.json", "swept-native.json", "sync-gone.json", "task-nudges-w1.json", "tools-fresh.json", "tools-live.json"]);
    // Unknown is not off (invariant 7): no list, nothing removed.
    assert.deepEqual(await sweepSessionFiles(dir, null, now + 10 * SESSION_FILE_TTL_MS), []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("the sweep never lowers 'Seen on N agents so far': a swept agent still counts, and the OK row stays", async () => {
  const { mkdtemp, mkdir, writeFile, utimes, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { sweepSessionFiles, SESSION_FILE_TTL_MS } = await import("../server/session-tools");
  const { nativeAgentCount } = await import("../server/onboarding");
  const { toolsCheck } = await import("../shared/onboarding");
  const dir = await mkdtemp(join(tmpdir(), "fu-native-count-"));
  try {
    const hook = join(dir, "hook-state"); await mkdir(hook);
    const old = (Date.now() - SESSION_FILE_TTL_MS - 60_000) / 1000;
    for (const id of ["a", "b", "c"]) { await writeFile(join(hook, `native-${id}.json`), "{}"); await utimes(join(hook, `native-${id}.json`), old, old); }
    assert.equal(await nativeAgentCount(dir), 3);
    await sweepSessionFiles(hook, new Set(["c"]));
    assert.equal(await nativeAgentCount(dir), 3, "two swept, still three seen");
    await sweepSessionFiles(hook, new Set());
    assert.equal(await nativeAgentCount(dir), 3, "every file swept, still three seen");
    const row = toolsCheck({ config: null, nativeAgents: await nativeAgentCount(dir), hookError: null }).find(r => r.id === "tools");
    assert.equal(row?.state, "ok");
    assert.match(row?.detail ?? "", /Seen on 3 agents so far/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
