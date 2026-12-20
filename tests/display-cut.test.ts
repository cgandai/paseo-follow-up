import test from "node:test";
import assert from "node:assert/strict";
import { syncTaskQuestions, needsYouQuestions } from "../server/questions";
import { updateObligation } from "../server/obligations";
import { questionSchema } from "../shared/questions";
import { violations } from "../shared/status-invariants";
import { clock, workspace } from "./fixtures";
import { clipText } from "../shared/clip-text";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * 2026-12-20, the developer: "you had your "needs you" item title cut off btw". A blocked task's Needs-you card took the
 * task's title cut at exactly 120 characters, mid-word and with no "…" ("… find the real cause, name i"). Invariant
 * `a-display-cut-ends-at-a-word`.
 */
const LONG = "Make the nightly export of the acme ledger survive a dropped connection, retry it twice, find the real cause, name its owner and write it up";

test("a-display-cut-ends-at-a-word: a blocked task's long title reaches its Needs-you card whole", () => {
  assert.ok(LONG.length > 120 && LONG.length < 300);
  const w = workspace({ prs: [], obligations: [] });
  updateObligation(w, { title: LONG, status: "blocked", ask: "Restart the ledger box and tell me when it's done.", need: "action", caller: "main-agent" });
  syncTaskQuestions(w, clock);
  assert.equal(w.questions.length, 1);
  assert.equal(w.questions[0].title, LONG, "the card's title is the task's title, not a prefix of it");
  assert.equal(questionSchema.parse(w.questions[0]).title, LONG, "and the stored shape keeps it");
  assert.deepEqual(violations(w, clock).filter(v => v.id === "a-display-cut-ends-at-a-word"), []);
});

test("a-display-cut-ends-at-a-word: a needs_you decision's title made from a long question ends at a word with …", () => {
  const w = workspace({ prs: [], obligations: [] });
  const question = `${"Should the acme ledger export keep retrying overnight when the warehouse connection drops, ".repeat(2)}or stop and wait for someone?`;
  needsYouQuestions(w, "main-agent", { decisions: [{ question, options: [{ label: "Keep retrying" }, { label: "Stop and wait" }], recommend: 0 }] }, "work-around", clock, null);
  const title = w.questions[0].title;
  assert.ok(title.endsWith("…"), `cut titles say so: ${title}`);
  const kept = title.slice(0, -1);
  assert.ok(question.startsWith(kept) && /[\s,]/.test(question.charAt(kept.length) || " "), `cut at a word: ${title}`);
});

test("a-display-cut-ends-at-a-word: a stored silent prefix of the task's title is a violation", () => {
  const w = workspace({ prs: [], obligations: [] });
  updateObligation(w, { title: LONG, status: "blocked", ask: "Restart the ledger box and tell me when it's done.", need: "action", caller: "main-agent" });
  syncTaskQuestions(w, clock);
  w.questions[0].title = LONG.slice(0, 120);
  assert.ok(violations(w, clock).some(v => v.id === "a-display-cut-ends-at-a-word"));
});

test("a-display-cut-ends-at-a-word: clipText cuts at a word and says so", () => {
  assert.equal(clipText("short enough", 20), "short enough", "text that fits is unchanged");
  assert.equal(clipText("find the real cause, name its owner", 31), "find the real cause, name its…");
  assert.equal(clipText("find the real cause, name its owner", 29), "find the real cause, name…", "never inside a word");
  assert.equal(clipText("find the real cause, name its owner", 22), "find the real cause…", "trailing punctuation goes before the …");
  assert.equal(clipText("supercalifragilisticexpialidocious", 10), "supercali…", "one long word is cut, with …");
  for (const max of [5, 12, 40]) assert.ok(clipText("a ".repeat(50), max).length <= max, "never longer than max");
  assert.equal(clipText("ab\u{1F600}cd", 4), "ab…", "never half an emoji");
});

/**
 * The class guard: display text (a title, label, name, question or heading) is never cut with a bare
 * `.slice(0, N)`. Cut it with clipText, or keep it whole and let the screen clamp it. A line that cuts something that
 * isn't read by a person (a token set, a stored identifier, a file name) says why with `// blind-cut-ok: <reason>`.
 */
test("a-display-cut-ends-at-a-word: no display text is cut with a bare .slice(0, N)", () => {
  const RE = /\b\w*(?:[tT]itle|[lL]abel|[qQ]uestion|stackName|[hH]eading|[nN]ame)\w*\)?(?:\??\.trim\(\))?\.slice\(0,\s*(?:\d+|[A-Z][\w.]*)\)(?!\.(?:join|map|filter|some|every|forEach)\b)/;
  const walk = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|mjs)$/.test(f) ? [p] : []; });
  const hits: string[] = [];
  for (const dir of ["server", "shared", "client"]) for (const file of walk(dir)) {
    if (/-source\.ts$/.test(file) || file.endsWith("list-fingerprint.ts") || file.endsWith("settings-index.mjs")) continue;
    const text = readFileSync(file, "utf8");
    if (/^\/\/ Vendored from /m.test(text.slice(0, 300))) continue;
    text.split("\n").forEach((line, i) => { if (RE.test(line) && !line.includes("blind-cut-ok:")) hits.push(`${file}:${i + 1}`); });
  }
  assert.deepEqual(hits, [], "cut these with clipText (shared/clip-text.ts), or keep them whole and clamp on screen");
});
