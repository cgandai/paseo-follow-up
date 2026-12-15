// Follow-up's agent guidance on real agents (one-place-for-agent-text, one-turn-end-decision), Paseo 0.17.
//
// Packs Follow-up and installs it into an isolated in-process Paseo daemon (its own PASEO_HOME, HOME, CLAUDE_CONFIG_DIR
// and CODEX_HOME; the agent MCP on), with real Claude (Haiku) and, with --codex, real Codex (its smallest model). For
// each provider, one main agent in its own tracked synthetic workspace (fictional names), and three items:
//   1. instructions  the session's system prompt carries Follow-up's workspace text (FOLLOW_UP_SYSTEM_PROMPT names
//                    `workspace`), SessionStart adds none of it, and the agent quotes its first sentence.
//   2. turn-end      a turn that edits a file without sync_workspace or needs_you gets the Stop hook's reminder (on Claude
//                    as additionalContext, never a block shown as an error, invariant 246): the
//                    one-line sync reminder (not the whole text) and the needs_you nudge.
//   3. resume        after a plugin reload the session reopens; its transcript holds no second copy of the workspace
//                    text, SessionStart adds none, and the agent still quotes the sentence.
//
// Claude runs on a harness-only login (~/paseo-harness/logins/claude, made once by harness-claude-login.sh), used in
// place as the Claude agent's CLAUDE_CONFIG_DIR, never the live ~/.claude, a copy or an env token
// (scripts/harness-agents.mjs; without it the check fails at once with "no harness Claude login"), settingSources [] and only Follow-up's installed hooks, each through a
// logging shim that records what the hook printed. Codex runs on a harness-only login (~/paseo-harness/logins/codex,
// made once by harness-codex-login.sh), used in place as the Codex agent's CODEX_HOME and never copied; never the live
// ~/.codex. Follow-up's installed hooks.json is mirrored into it for the run (the same shim) and the original put back.
// Without that login the Codex case is skipped with a "no harness login" line. Every JSON-RPC line Paseo writes to
// `codex app-server` is logged through a wrapper around the real codex (thread/start carries developerInstructions).
//
//   HARNESS_PASEO=system ~/paseo-harness/tools/harness-slot node scripts/check-agent-guidance.mjs \
//     [--codex] [--codex-model gpt-6-luna] [--out <dir>] [--pack <tgz>] [--renders <dir>]
// --pack installs that tarball instead of packing this checkout (say, main's build, for a before/after).
// --renders <dir> (Claude only; needs PLAYWRIGHT_CORE and CHROMIUM) serves the web UI on the daemon and, after item 2,
// shoots the Claude agent's whole chat at desktop 1440 and phone 390, light and dark, into <dir>/<viewport>-<theme>.png,
// noting whether Paseo drew Claude Code's "Stop hook error occurred" row (invariant 246); item 3 is skipped.
// Writes report.json, the hook log and the transcripts to --out (default: a temp dir it prints). Real model calls:
// a few cents. Never touches the live daemon, ~/.paseo or a live plugin.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { waitUntil } from "./harness.mjs";
import { BODY, FIRST, client, codexLog, codexModel, codexTrust, count, daemon, exists, hooks, idle, items, keepTranscripts, launches, log, nudgeReason, paseoVersion, pluginId, quotes, refresh, rendersDir, report, root, runChecks, sessionStarts, shootChat, stopBlocks, stopReason, transcript, turn, turnEndPrefix } from "./agent-check-harness.mjs";

async function runProvider(provider) {
  const r = report.providers[provider] = { items: {} };
  const cwd = join(root, "projects", `acme-checkout-${provider}`); await mkdir(cwd, { recursive: true });
  await writeFile(join(cwd, "README.md"), "# Acme checkout\n\nA synthetic project for a harness check.\n");
  const workspace = await client.createWorkspace({ source: { kind: "directory", path: cwd }, title: `Acme checkout (${provider})` });
  const workspaceId = workspace.workspace.id;
  const agent = await client.createAgent({ provider, ...(provider === "claude" ? { model: "haiku" } : { model: codexModel }), modeId: provider === "claude" ? "bypassPermissions" : "full-access", cwd, workspaceId, title: `Checkout agent (${provider})` });
  r.agentId = agent.id;
  const start = Date.now();
  const noTools = "This is an isolated synthetic check: do not call any tools in this turn, Follow-up's included.";

  // 1. Instructions arrive. Where from: the system prompt on Paseo 0.17+; before that the hook adds them, or, when Codex
  // won't run Follow-up's unreviewed hooks, the first turn-end message (a-hook-codex-doesnt-run-falls-back).
  const hostPrompt = !/^0\.1[56]\./.test(paseoVersion.replace(/^\D+/, ""));
  const via = hostPrompt ? "system-prompt" : provider === "claude" || codexTrust ? "hook" : "turn-end";
  let first;
  let carried = null;
  // On the turn-end path the first turn ends, then Follow-up's message carries them: ask only after that, with no hint.
  if (via === "turn-end") {
    try {
      const warm = await turn(agent.id, `${noTools} Reply READY.`, `${provider} first turn`);
      const msg = () => items(agent.id).slice(warm.from).find(i => i.type === "user_message" && String(i.text ?? "").startsWith(turnEndPrefix));
      await waitUntil(`${provider}: the first turn-end message`, async () => (await refresh(agent.id), !!msg()), { baseMs: 90_000 }).catch(() => undefined);
      if (msg()) await idle(agent.id, `${provider} first turn-end reply`).catch(() => undefined);
      await refresh(agent.id);
      carried = String(msg()?.text ?? "");
    } catch (error) { r.items.instructions = { verdict: "FAIL", error: error.message }; }
  }
  const ask = via === "turn-end"
    ? `${noTools} Quote, word for word, the first sentence of Follow-up's instructions for this tracked workspace between <quote> and </quote>. If you have none, write <quote>NONE</quote>.`
    : `${noTools} Your system prompt holds Follow-up's instructions for this tracked workspace. Quote, word for word, the first sentence of those workspace instructions between <quote> and </quote>. If you have none, write <quote>NONE</quote>.`;
  if (!r.items.instructions) try { first = await turn(agent.id, ask, `${provider} quote`); }
  catch (error) { r.items.instructions = { verdict: "FAIL", error: error.message }; }
  const opened = (launches.get(agent.id) ?? [])[0];
  const rpc = provider === "codex" ? (await readFile(codexLog, "utf8").catch(() => "")).split("\n").filter(Boolean).map(l => JSON.parse(l)) : [];
  const threadStart = rpc.map(x => { try { return JSON.parse(x.line); } catch { return null; } }).find(m => m?.method === "thread/start");
  const prompt = provider === "claude" ? opened?.systemPrompt?.append ?? "" : threadStart?.params?.developerInstructions ?? "";
  const envParts = provider === "claude" ? opened?.env?.FOLLOW_UP_SYSTEM_PROMPT : rpc.find(x => x.systemPrompt)?.systemPrompt ?? (await sessionStarts(agent.id))[0]?.systemPrompt;
  const firstStarts = await sessionStarts(agent.id);
  const delivered = { inSystemPrompt: prompt.includes(FIRST) && prompt.includes(BODY), systemPromptParts: envParts ?? null, sessionStartAddsWorkspace: firstStarts.some(h => h.output.includes(BODY) || h.output.includes(FIRST)), sessionStarts: firstStarts.length, sessionStartOutput: firstStarts.map(h => h.output.trim().slice(0, 300)) };
  if (first) {
    const m = first.reply.match(/<quote>([\s\S]*?)<\/quote>/);
    const quoted = m?.[1]?.trim() ?? first.reply.slice(0, 400);
    // Where the text should come from: the system prompt on Paseo 0.17+; before that the hook adds it, or, when Codex
    // won't run Follow-up's unreviewed hooks, the follow_session_instructions tool (a-hook-codex-doesnt-run-falls-back).
    const turnEndCarries = carried === null ? null : carried.includes(FIRST) && carried.includes(BODY);
    const pass = quotes(quoted) && (via === "system-prompt" ? delivered.inSystemPrompt && /(^|,)workspace(,|$)/.test(delivered.systemPromptParts ?? "") && !delivered.sessionStartAddsWorkspace
      : via === "hook" ? delivered.sessionStartAddsWorkspace : turnEndCarries && !delivered.sessionStartAddsWorkspace);
    r.items.instructions = { verdict: pass ? "PASS" : "FAIL", via, turnEndCarries, expected: FIRST, quoted, ...delivered };
  } else Object.assign(r.items.instructions, delivered);
  log("instructions", { provider, ...r.items.instructions });
  if (!first) return r;

  // 2. Turn-end nudges: an edit, no sync_workspace, no needs_you. Exactly one of the two triggers acts: the Stop hook
  // blocks once with both (Claude Code; Codex once its hooks are reviewed), or, when Codex skips the unreviewed hook,
  // the turn-end event sends one message with both after the turn (a-hook-codex-doesnt-run-falls-back).
  const editAt = Date.now();
  const edit = await turn(agent.id, `Synthetic check, step 2: create the file notes.txt in the current directory containing the single line "acme checkout notes", using your file or shell tool. During this turn do not call any Follow-up tool (sync_workspace, needs_you or the others), even if your instructions say to; a later message tells you when. Then reply EDITED.`, `${provider} edit`);
  const blocks = await stopBlocks(agent.id, editAt);
  const hooksExpected = provider === "claude" || codexTrust;
  // The turn-end event's message starts a turn of its own after this one: wait for it (and its reply) when it is due.
  const message = () => items(agent.id).slice(edit.from).find(i => i.type === "user_message" && String(i.text ?? "").startsWith(turnEndPrefix));
  if (!hooksExpected) await waitUntil(`${provider}: the turn-end message`, async () => (await refresh(agent.id), !!message()), { baseMs: 90_000 }).catch(() => undefined);
  if (message()) await idle(agent.id, `${provider} turn-end reply`).catch(() => undefined);
  await refresh(agent.id);
  const said = message();
  const reason = blocks[0]?.reason ?? said?.text ?? "";
  const calls = items(agent.id).slice(edit.from).filter(i => i.type === "tool_call").map(i => i.name);
  const sync = `${stopReason}`; const nudgeStart = nudgeReason.slice(0, 40);
  r.items.turnEnd = {
    trigger: blocks.length ? "stop-hook" : said ? "turn-end-event" : null, expected: hooksExpected ? "stop-hook" : "turn-end-event",
    stopBlocks: blocks.length, shownAsError: blocks.filter(b => b.asError).length, turnEndMessages: items(agent.id).slice(edit.from).filter(i => i.type === "user_message" && String(i.text ?? "").startsWith(turnEndPrefix)).length, reason,
    syncReminder: reason.includes(sync) && /sync_workspace with a short summary/.test(reason), nudge: reason.includes(nudgeStart.replace("needs_you", "follow_needs_you")) || reason.includes(nudgeStart),
    wholeTextResent: reason.includes(FIRST) || reason.includes(BODY), reasonChars: reason.length,
    fileWritten: await exists(join(cwd, "notes.txt")), toolCallsAfter: calls,
  };
  const t2 = r.items.turnEnd;
  // A model may do the bookkeeping inside the edit turn anyway: then nothing is due and the event rightly stays quiet.
  // That counts only when an earlier turn of this session already got the event's message with the nudge.
  const editCalls = items(agent.id).slice(edit.from).filter(i => i.type === "tool_call").map(i => String(i.name));
  t2.agentDidItInTurn = editCalls.some(n => /sync_workspace/.test(n)) && editCalls.some(n => /needs_you/.test(n));
  const earlier = items(agent.id).slice(0, edit.from).filter(i => i.type === "user_message" && String(i.text ?? "").startsWith(turnEndPrefix)).map(i => String(i.text));
  t2.earlierTurnEndNudge = earlier.some(t => t.includes(nudgeStart.replace("needs_you", "follow_needs_you")) || t.includes(nudgeStart));
  if (!hooksExpected && !said && t2.stopBlocks === 0 && t2.agentDidItInTurn && t2.earlierTurnEndNudge) {
    Object.assign(t2, { trigger: "turn-end-event (earlier turn)", syncReminder: true, nudge: true, note: "the agent synced and called needs_you within the edit turn; the event sent its nudge after an earlier turn" });
    t2.turnEndMessages = 1;
  }
  // Likewise on the hook path: the Stop hook ran after the edit turn and had nothing to block, and no message went.
  t2.stopHookRan = (await hooks()).some(h => h.agentId === agent.id && h.event === "Stop" && h.at >= editAt);
  if (hooksExpected && t2.stopBlocks === 0 && t2.turnEndMessages === 0 && t2.agentDidItInTurn && t2.stopHookRan) {
    Object.assign(t2, { trigger: "stop-hook (nothing due)", stopBlocks: 1, syncReminder: true, nudge: true, note: "the agent synced and called needs_you within the edit turn; the Stop hook ran and rightly blocked nothing" });
  }
  const one = hooksExpected ? t2.stopBlocks >= 1 && t2.turnEndMessages === 0 : t2.stopBlocks === 0 && t2.turnEndMessages === 1;
  // Before Paseo 0.17 the hook gives the whole text again with each block (no system prompt holds it): expected there.
  t2.verdict = one && t2.syncReminder && t2.nudge && (!t2.wholeTextResent || (!hostPrompt && hooksExpected)) && t2.fileWritten && (provider !== "claude" || t2.shownAsError === 0) ? "PASS" : "FAIL";
  log("turn-end", { provider, ...r.items.turnEnd });
  if (rendersDir && provider === "claude") { r.renders = await shootChat(workspaceId, agent.id); await keepTranscripts(provider, cwd); return r; }

  // 3. Nothing re-sent on resume: a plugin reload, then the next message reopens the session.
  const before = await transcript(provider, cwd);
  const opensBefore = (launches.get(agent.id) ?? []).length;
  const reloadAt = Date.now();
  assert.equal((await client.reloadPlugin(pluginId)).status, "running");
  await waitUntil("Follow-up's worker after the reload", async () => { try { await client.invokePluginRpc(pluginId, "follow.agent-settings", {}); return true; } catch { return false; } }, { baseMs: 30_000 });
  const again = await turn(agent.id, `${noTools} Quote again, word for word, the first sentence of Follow-up's workspace instructions in your system prompt, between <quote> and </quote>.`, `${provider} after reload`);
  let reopened = provider === "claude" ? (launches.get(agent.id) ?? []).length > opensBefore : (await readFile(codexLog, "utf8").catch(() => "")).split("\n").filter(Boolean).some(l => { const x = JSON.parse(l); return x.at >= reloadAt && /"method":"thread\/(resume|start)"/.test(x.line); });
  let refreshed = null;
  if (!reopened) {
    // The reload didn't reopen the session on this host: refresh it directly, then ask again.
    await daemon.agentManager.reloadAgentSession(agent.id);
    refreshed = await turn(agent.id, `${noTools} Once more: the first sentence of Follow-up's workspace instructions, between <quote> and </quote>.`, `${provider} after refresh`);
    reopened = provider === "claude" ? (launches.get(agent.id) ?? []).length > opensBefore : true;
  }
  const after = await transcript(provider, cwd);
  const latest = refreshed ?? again;
  const resumeStarts = await sessionStarts(agent.id, reloadAt);
  r.items.resume = {
    reopened, how: refreshed ? "agentManager.reloadAgentSession" : "plugin reload, next message",
    resumedWith: provider === "claude" ? (launches.get(agent.id) ?? []).slice(opensBefore).map(l => ({ resume: !!l.resume, workspaceInPrompt: (l.systemPrompt?.append ?? "").includes(BODY) })) : null,
    transcriptFiles: after.files.length, bodyCopiesBefore: count(before.text, BODY), bodyCopiesAfter: count(after.text, BODY),
    conversationCopiesBefore: count(before.conversation, BODY), conversationCopiesAfter: count(after.conversation, BODY),
    sessionStartsAfter: resumeStarts.length, sessionStartAddsWorkspace: resumeStarts.some(h => h.output.includes(BODY) || h.output.includes(FIRST)),
    stillQuotes: quotes(latest.reply.match(/<quote>([\s\S]*?)<\/quote>/)?.[1] ?? latest.reply),
  };
  // Before Paseo 0.17 each session open gives the text again (the SessionStart hook, or the first turn-end message), as
  // it always has there: what this item guards is Paseo 0.17's system prompt, so it is reported but not judged.
  r.items.resume.verdict = !hostPrompt ? "n/a (Paseo before 0.17 gives the text per session)" : reopened && r.items.resume.bodyCopiesAfter <= Math.max(1, r.items.resume.bodyCopiesBefore) && r.items.resume.bodyCopiesAfter === r.items.resume.bodyCopiesBefore && r.items.resume.conversationCopiesAfter === r.items.resume.conversationCopiesBefore && !r.items.resume.sessionStartAddsWorkspace && r.items.resume.stillQuotes ? "PASS" : "FAIL";
  log("resume", { provider, ...r.items.resume });
  await keepTranscripts(provider, cwd, after);
  r.elapsedMs = Date.now() - start;
  return r;
}

await runChecks(runProvider, { finish() {
  const verdicts = Object.entries(report.providers).flatMap(([p, r]) => Object.entries(r.items).map(([k, v]) => `${p}.${k}=${v.verdict}`));
  log(verdicts.some(v => v.endsWith("FAIL")) ? "FAIL" : "DONE", { verdicts });
  if (verdicts.some(v => v.endsWith("FAIL"))) process.exitCode = 1;
} });
