import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fileTempDir } from "./support/store-temp-dir.ts";
import { readPins, mcpMismatch, installedDrift, npmSpecs, compare, PACKAGES } from "../scripts/pins.mjs";

/**
 * agent-pins-one-source. 2026-12-13: the harness pinned Paseo 0.15.4 with claude 2.1.220 (scripts/harness-pins.json)
 * while CI pinned Paseo 0.15.2 with claude 2.1.300 in five workflow lines; 2.1.300 asks for MCP 2026-07-28, 0.15.x
 * serves through 2025-11-25, so a real agent on CI's pins got no Paseo tools, and no CI check noticed (2026-12-17). One
 * file, scripts/agent-pins.json, now pins the set; workflows install through scripts/pins.mjs and harness-slot through
 * install-agent-clis.mjs, and check-agent-tools (test:install) proves a real agent on the pins lists Follow-up's tools.
 */
const pins = readPins();
const workflows = readdirSync(new URL("../.github/workflows/", import.meta.url)).filter(f => f.endsWith(".yml"))
  .map(name => ({ name, text: readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), "utf8") }));
const pinsDir = fileTempDir("agent-pins-");
let written = 0;
const writePins = (value: object) => { const file = join(pinsDir, `agent-pins-${++written}.json`); writeFileSync(file, JSON.stringify(value)); return file; };
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("one exact set, a 0.15 host, and a claude that speaks its MCP protocol", () => {
  for (const name of Object.values(PACKAGES)) assert.match(pins[name], /^\d+\.\d+\.\d+$/, `${name} is an exact version`);
  assert.match(pins[PACKAGES.paseo], /^0\.15\./, "a 0.15 host: 0.16+ runs background work itself and Wait's job cases never attach");
  assert.equal(mcpMismatch(pins), null);
});

test("the harness's newest Paseo is one exact pin here, newer than the CI host (HARNESS_PASEO=newest)", () => {
  // 2026-12-18: the label was HARNESS_PASEO=0.16 and ran whatever ~/.local held (0.21.5), so a live Paseo update moved
  // every 0.16+ render without a diff. harness-slot now runs exactly this version, read from this file.
  assert.match(pins.newestPaseo, /^\d+\.\d+\.\d+$/);
  assert.ok(compare(pins.newestPaseo, "0.16.0") >= 0 && compare(pins.newestPaseo, pins[PACKAGES.paseo]) > 0, pins.newestPaseo);
  assert.equal(execFileSync(process.execPath, [fileURLToPath(new URL("../scripts/pins.mjs", import.meta.url)), "--newest-paseo"], { encoding: "utf8" }).trim(), pins.newestPaseo);
  assert.throws(() => readPins(writePins({ ...pins, newestPaseo: "0.21" })), /no exact newestPaseo/);
});

test("a pair that can't agree on MCP is refused, with both versions named", () => {
  assert.equal(mcpMismatch({ ...pins, [PACKAGES.claude]: "2.1.300" }), `claude 2.1.300 asks for MCP 2026-07-28, Paseo ${pins[PACKAGES.paseo]} supports through 2025-11-25`);
  assert.equal(mcpMismatch({ ...pins, [PACKAGES.claude]: "2.1.221" })?.startsWith("claude 2.1.221 asks for MCP 2026-07-28"), true);
  assert.equal(mcpMismatch({ ...pins, [PACKAGES.claude]: "2.1.200" }), null);
  assert.match(mcpMismatch({ ...pins, [PACKAGES.paseo]: "0.14.9" }) ?? "", /no MCP protocol recorded for Paseo 0\.14\.9/);
});

/** Each `run: |` block of a workflow, as its lines (a step's shell script). */
const runBlocks = (text: string) => {
  const blocks: string[][] = []; const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const head = /^(\s*)(?:- )?run: \|\s*$/.exec(lines[i]); if (!head) continue;
    const body: string[] = []; const indent = head[1].length;
    for (let j = i + 1; j < lines.length && (lines[j].trim() === "" || lines[j].search(/\S/) > indent); j++) body.push(lines[j].trim());
    blocks.push(body);
  }
  return blocks;
};
// A tree a workflow checks out at another revision (a release tag, a probe's or planted run's sha) can predate
// scripts/pins.mjs, so those read the pins from the workflow's own revision (CodeRabbit on #1011, 2026-12-18).
const OTHER_REVISION = /ref: \$\{\{ (inputs\.|env\.RELEASE_TAG)/;
const OWN_REVISION_PINS = /^specs=\$\(node ("\$RUNNER_TEMP\/pins\/pins\.mjs"|\.pins\/scripts\/pins\.mjs) --npm\b/;

test("no workflow installs Paseo or an agent CLI at a version of its own", () => {
  for (const { name, text } of workflows) {
    for (const pkgName of Object.values(PACKAGES)) assert.doesNotMatch(text, new RegExp(`${pkgName.replace(/[/.]/g, "\\$&")}@\\d`), `${name} pins ${pkgName} itself; install it from scripts/pins.mjs --npm`);
    // No command substitution inside npm's argument list: a failing $(…) there leaves a bare `npm install --global`.
    for (const line of text.split("\n").filter(l => /npm (install|i) (-g|--global)\b/.test(l) && !/--global npm@/.test(l) && !/^\s*#/.test(l))) assert.match(line.trim(), /^npm install --global \$specs$/, `${name}: ${line.trim()}`);
  }
  const installers = workflows.filter(w => /npm install --global \$specs/.test(w.text)).map(w => w.name).sort();
  assert.deepEqual(installers, ["ci.yml", "publish-npm.yml", "scale-live.yml", "scale-planted.yml", "scale-probe.yml"]);
});

test("a pins failure fails its step, and a tree at another revision reads the workflow's own pins", () => {
  for (const { name, text } of workflows) {
    for (const block of runBlocks(text).filter(b => b.includes("npm install --global $specs"))) {
      // set -euo pipefail first, and the specs resolved in their own assignment before the install.
      assert.equal(block[0], "set -euo pipefail", `${name}: ${block.join(" / ")}`);
      const at = block.indexOf("npm install --global $specs");
      const assign = block.slice(0, at).filter(l => l.startsWith("specs=$(node "));
      assert.equal(assign.length, 1, `${name}: one specs assignment before the install`);
      assert.match(assign[0], /pins\.mjs"? --npm\b/, `${name}: ${assign[0]}`);
      if (OTHER_REVISION.test(text)) assert.match(assign[0], OWN_REVISION_PINS, `${name} checks out another revision, so its pins come from the workflow's own (${assign[0]})`);
    }
  }
  // The rule has teeth: the shapes CodeRabbit caught fail it.
  assert.equal(runBlocks("      - run: |\n          npm install --global $specs\n").length, 1);
  assert.doesNotMatch("specs=$(node scripts/pins.mjs --npm)", OWN_REVISION_PINS);
  assert.doesNotMatch("specs=$(node head/scripts/pins.mjs --npm)", OWN_REVISION_PINS);
  assert.match('specs=$(node "$RUNNER_TEMP/pins/pins.mjs" --npm)', OWN_REVISION_PINS);
  assert.match("specs=$(node .pins/scripts/pins.mjs --npm)", OWN_REVISION_PINS);
});

test("npm specs and drift read the same file", async () => {
  assert.deepEqual(npmSpecs(pins), Object.values(PACKAGES).map(n => `${n}@${pins[n]}`));
  assert.throws(() => npmSpecs(pins, ["left-pad"]), /pins no left-pad/);
  const on = (versions: Record<string, string | null>) => async (command: string) => { const v = versions[command]; if (v == null) throw new Error("ENOENT"); return `${v} (fixture)\n`; };
  assert.deepEqual(await installedDrift(pins, on({ paseo: pins[PACKAGES.paseo], claude: pins[PACKAGES.claude], codex: pins[PACKAGES.codex] })), []);
  assert.deepEqual(await installedDrift(pins, on({ paseo: "0.15.2", claude: "2.1.300", codex: null })), [
    `paseo on PATH is 0.15.2, the pin is @getpaseo/cli@${pins[PACKAGES.paseo]}`,
    `claude on PATH is 2.1.300, the pin is @anthropic-ai/claude-code@${pins[PACKAGES.claude]}`,
    `codex on PATH is missing, the pin is @openai/codex@${pins[PACKAGES.codex]}`,
  ]);
});

test("test:install runs a real agent on the pins (check-agent-tools)", () => {
  assert.match(pkg.scripts["test:install"], /node scripts\/check-agent-tools\.mjs/);
});
