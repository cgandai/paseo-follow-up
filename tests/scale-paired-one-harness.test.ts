import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pairedReadCommand } from "../scripts/paired-base.mjs";

// a-paired-round-measures-both-trees-with-one-scale-check (invariant 1087): the head's scale-check reads both trees, so
// a PR that changes the measurement (2026-12-19: #1055's settle hold) is paired against its base measured the same way.
// #1082's round read its head through #1055's scale-check (each window held ~190 s) and its base through main's (no
// hold): -1/+8/+8/+6 MB with no worker change behind it; the base leg that also waited read like the heads.
test("one harness: both legs run the head's scale-check, the base leg on the base's plugin", () => {
  const dirs = { headDir: "/w/head", baseDir: "/w/base" };
  const head = pairedReadCommand("head", { ...dirs, args: ["--idle", "90"] });
  const base = pairedReadCommand("base", { ...dirs, args: ["--idle", "90"] });
  assert.equal(base.cwd, "/w/head", "the base leg runs in the head's tree: the head's scale-check measures it");
  assert.equal(head.cwd, "/w/head");
  assert.deepEqual(head.argv, ["scripts/scale-check.mjs", "--idle", "90", "--budgets-report-only"]);
  assert.deepEqual(base.argv, ["scripts/scale-check.mjs", "--idle", "90", "--budgets-report-only", "--plugin-from", "/w/base"], "the base's plugin, packed from the base's tree");
  assert.match(base.harness, /head's scale-check/);
});

test("one harness: scale-paired and the release probe read through it", () => {
  const paired = readFileSync("scripts/scale-paired.mjs", "utf8");
  assert.match(paired, /pairedReadCommand\(tree, \{ headDir, baseDir: pairDir, args: runArgs \}\)/, "every read goes through pairedReadCommand, the ancestor walk's base too");
  assert.doesNotMatch(paired, /tree === "base" \? pairDir : headDir/, "no read runs in the base's own tree");
  const check = readFileSync("scripts/scale-check.mjs", "utf8");
  assert.match(check, /arg\("plugin-from", null\)/, "scale-check packs the plugin from another tree");
  const probe = readFileSync(".github/workflows/scale-probe.yml", "utf8");
  assert.match(probe, /cd head && npm run test:scale -- \$from/, "the release probe reads both trees through the head's test:scale");
  assert.match(probe, /from="--plugin-from \$GITHUB_WORKSPACE\/base"/);
});

