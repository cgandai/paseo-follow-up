import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";

/**
 * every-workflow-step-parses (invariant 1124, 2026-12-20): scale-probe.yml's paired probe echoed
 * "...${from:+ (base's plugin from base/)}" inside double quotes. Inside `${var:+word}` the apostrophe opens a quote that
 * never closes, so bash refused the whole step ("unexpected EOF while looking for matching `''") before it measured
 * anything. Every pair exited 2 on main from 1a555a51 on, and the 2.10.0-beta.2 release was refused because the probe
 * that confirms a drift warning never ran. A step is only seen running on GitHub, so this reads every workflow's `run:`
 * steps and has bash parse each one (`bash -n`) with GitHub's `${{ }}` expressions stood in for.
 */
const DIR = ".github/workflows";

/** Each `run:` step of a workflow: its line and its script, block scalars (`|`, `>`) read by indentation. */
export function runSteps(yml: string): { line: number; script: string }[] {
  const lines = yml.split("\n");
  const out: { line: number; script: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i]!.match(/^(\s*)(?:- )?run:\s*(.*)$/);
    if (!m) continue;
    const indent = m[1]!.length + (lines[i]!.trimStart().startsWith("- ") ? 2 : 0);
    const rest = m[2]!.trim();
    if (!/^[|>][-+]?$/.test(rest)) { out.push({ line: i + 1, script: rest.replace(/^(["'])(.*)\1$/, "$2") }); continue; }
    const body: string[] = [];
    let j = i + 1;
    for (; j < lines.length; j++) {
      const l = lines[j]!;
      if (l.trim() && l.length - l.trimStart().length <= indent) break;
      body.push(l);
    }
    const cut = Math.min(...body.filter(l => l.trim()).map(l => l.length - l.trimStart().length));
    out.push({ line: i + 1, script: body.map(l => l.slice(cut)).join("\n") });
    i = j - 1;
  }
  return out;
}

/** bash's verdict on a step: null when it parses, else bash's error. GitHub's expressions become a plain word. */
export function bashParseError(script: string): string | null {
  const r = spawnSync("bash", ["-n"], { input: script.replace(/\$\{\{[\s\S]*?\}\}/g, "GHEXPR"), encoding: "utf8" });
  return r.status === 0 ? null : (r.stderr || `exit ${r.status}`).trim();
}

test("every workflow run: step parses as bash", () => {
  const bad: string[] = [];
  let steps = 0;
  for (const f of readdirSync(DIR).filter(f => /\.ya?ml$/.test(f))) {
    for (const s of runSteps(readFileSync(`${DIR}/${f}`, "utf8"))) {
      steps++;
      const err = bashParseError(s.script);
      if (err) bad.push(`${DIR}/${f}:${s.line}: ${err}`);
    }
  }
  assert.ok(steps > 30, `read the workflows' run steps (${steps})`);
  assert.deepEqual(bad, []);
});

test("the check catches an apostrophe inside ${var:+...} and reads block steps whole", () => {
  const yml = [
    "jobs:",
    "  probe:",
    "    steps:",
    "      - name: echo",
    "        run: |",
    "          from=x",
    `          echo "the head's scale-check\${from:+ (base's plugin from base/)}"`,
    "      - run: echo ${{ github.sha }} done",
    "      - name: fine",
    "        run: |",
    `          echo "the head's scale-check\${from:+ (the base plugin from base/)}"`,
    "          if [ -n \"$x\" ]; then",
    "            echo ok",
    "          fi",
  ].join("\n");
  const steps = runSteps(yml);
  assert.equal(steps.length, 3);
  assert.match(bashParseError(steps[0]!.script) ?? "", /unexpected EOF/);
  assert.equal(bashParseError(steps[1]!.script), null);
  assert.equal(bashParseError(steps[2]!.script), null);
  assert.equal(steps[2]!.script.split("\n").length, 4);
});
