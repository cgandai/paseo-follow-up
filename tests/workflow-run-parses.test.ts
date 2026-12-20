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
 * steps as YAML decodes them and has bash parse each one (`bash -n`) with GitHub's `${{ }}` expressions stood in for.
 */
const DIR = ".github/workflows";

const DOUBLE_ESCAPES: Record<string, string> = {
  "0": "\0", a: "\x07", b: "\b", t: "\t", "\t": "\t", n: "\n", v: "\v", f: "\f", r: "\r", e: "\x1b", " ": " ", '"': '"',
  "/": "/", "\\": "\\", N: "\x85", _: "\xa0", L: " ", P: " ",
};

/** A one-line YAML scalar as YAML reads it: double quotes take escapes, single quotes double their apostrophe, a plain
 * value ends before a comment. */
export function decodeScalar(v: string): string {
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    return v.slice(1, -1).replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)/g, (_, e: string) =>
      e.length > 1 ? String.fromCodePoint(parseInt(e.slice(1), 16)) : DOUBLE_ESCAPES[e] ?? e);
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  return v.replace(/\s+#.*$/, "");
}

/** A `>` block's lines folded as YAML folds them: lines join with a space, a blank line is a newline, and
 * more-indented lines keep their breaks. */
export function fold(lines: string[]): string {
  let out = "";
  let prev: "text" | "blank" | "more" | null = null;
  for (const l of lines) {
    const kind = !l.trim() ? "blank" : /^\s/.test(l) ? "more" : "text";
    if (prev === null) out += kind === "blank" ? "\n" : l;
    else if (kind === "blank") out += "\n";
    else if (kind === "text" && prev === "text") out += " " + l;
    else out += (prev === "blank" ? "" : "\n") + l;
    prev = kind;
  }
  return out;
}

/** Each `run:` step of a workflow: its line and its script as YAML decodes it. Block scalars (`|`, `>`, with an
 * indentation or chomping indicator and a trailing comment) are read by indentation, and `>` is folded. */
export function runSteps(yml: string): { line: number; script: string }[] {
  const lines = yml.split("\n");
  const out: { line: number; script: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i]!.match(/^(\s*)(?:- )?run:\s*(.*)$/);
    if (!m) continue;
    const indent = m[1]!.length + (lines[i]!.trimStart().startsWith("- ") ? 2 : 0);
    const rest = m[2]!.trim();
    const header = rest.match(/^([|>])(?:[1-9][-+]?|[-+][1-9]?)?(?:\s+#.*)?$/);
    if (!header) { out.push({ line: i + 1, script: decodeScalar(rest) }); continue; }
    const body: string[] = [];
    let j = i + 1;
    for (; j < lines.length; j++) {
      const l = lines[j]!;
      if (l.trim() && l.length - l.trimStart().length <= indent) break;
      body.push(l);
    }
    while (body.length && !body[body.length - 1]!.trim()) body.pop();
    const cut = Math.min(...body.filter(l => l.trim()).map(l => l.length - l.trimStart().length));
    const text = body.map(l => l.slice(cut));
    out.push({ line: i + 1, script: header[1] === ">" ? fold(text) : text.join("\n") });
    i = j - 1;
  }
  return out;
}

/** GitHub's `${{ }}` expressions, read whole: a `}}` inside a quoted string ('' escapes an apostrophe) doesn't end one. */
const EXPRESSION = /\$\{\{(?:'(?:[^']|'')*'|[^'}]|\}(?!\}))*\}\}/g;

/** bash's verdict on a step: null when it parses, else bash's error. GitHub's expressions become a plain word. */
export function bashParseError(script: string): string | null {
  const r = spawnSync("bash", ["-n"], { input: script.replace(EXPRESSION, "GHEXPR"), encoding: "utf8" });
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

test("the check reads each step as YAML decodes it", () => {
  const one = (yml: string) => { const s = runSteps(`steps:\n${yml}`); assert.equal(s.length, 1); return s[0]!.script; };
  // A quoted value is decoded: the escaped quote is a real one, so the step doesn't parse.
  const escaped = one('  - run: "echo \\"unterminated"');
  assert.equal(escaped, 'echo "unterminated');
  assert.match(bashParseError(escaped) ?? "", /unexpected EOF/);
  assert.equal(one("  - run: 'echo ''hi'''"), "echo 'hi'");
  assert.equal(one("  - run: echo ok # a comment"), "echo ok");
  // A block header may carry an indentation or chomping indicator and a comment.
  assert.equal(one("  - run: |2 # explanation\n      echo ok"), "echo ok");
  assert.equal(one("  - run: |-\n      echo ok"), "echo ok");
  // A folded block is folded: its lines become one command, which bash refuses.
  const folded = one("  - run: >\n      echo start\n      if true; then\n      echo ok\n      fi");
  assert.equal(folded, "echo start if true; then echo ok fi");
  assert.notEqual(bashParseError(folded), null);
  assert.equal(fold(["a", "b", "", "c", "  d", "e"]), "a b\nc\n  d\ne");
  // A "}}" inside an expression's quoted string doesn't end it.
  assert.equal(bashParseError("echo ${{ 'a}}b' }} done"), null);
  assert.equal(bashParseError("echo ${{ format('it''s {0}}', x) }}"), null);
});
