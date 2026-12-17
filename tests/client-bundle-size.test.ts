// The client Paseo compiles from the shipped entry stays inside its byte budget, and its names are short (P2: the
// shipped entry is identifier-minified and reads each external once, scripts/build-client.mjs). Measured on what the
// phone actually evaluates: the shipped entry compiled the way Paseo compiles a plugin's client (compiler-build.js:
// a cjs bundle, then a whitespace and syntax minify with identifiers kept).
import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { build, transform } from "esbuild";
// @ts-expect-error: a plain .mjs build script, no types
import { buildClientEntry, CLIENT_EXTERNALS } from "../scripts/build-client.mjs";

/**
 * Bytes of the compiled client, raw and gzip. 2026-12-16 at this budget's change: 2,276,214 raw / 700,141 gzip
 * (unminified it was 3,071,864 / 789,374). Raise a budget only with the reason in the PR.
 * 2026-12-17 (PR #900, a-list-carries-live-work): main 2,445,084 / 745,356, with the PR 2,453,735 / 748,250. The client
 * projects a read's whole workspace into the lite list form itself (shared/list.ts listEntry -> shared/lite-list.ts
 * liteHistory, schemas for patches), +8,651 / +2,894; raised to cover that, not to restore headroom.
 * 2026-12-17 (PR #1006, tools-turn-on-waits-for-a-person, landing #916/#918): main 2,461,256 / 750,132, with the PR
 * 2,466,443 / 751,555. Turn on beside the tools-off reason (client/tools-off.tsx TurnOn, its confirm line and result, the
 * notice's lead slot) and its words, +5,187 / +1,423; nothing in it was dead (its config helpers already tree-shake out).
 * Raw raised by the 1,443 it went over, rounded up; gzip still fits. Its review fixes (a Turn on result cleared when
 * the switch reads off again, the confirm closed when the switch went back on elsewhere, re-asking while Paseo's patch
 * runs) took it to 2,467,001: +558, raised by that, rounded up.
 */
export const CLIENT_BUDGET = { raw: 2_467_600, gzip: 755_000 };

const root = fileURLToPath(new URL("..", import.meta.url));
const shipped: string = await buildClientEntry();

async function paseoCompile(code: string): Promise<string> {
  const bundled = await build({
    stdin: { contents: code, loader: "js", resolveDir: root, sourcefile: "index.client.ts" }, absWorkingDir: root, bundle: true,
    format: "cjs", platform: "neutral", target: "es2020", mainFields: ["module", "main"], loader: { ".svg": "text" },
    supported: { "async-await": false }, external: CLIENT_EXTERNALS, write: false, logLevel: "silent",
  });
  const min = await transform(bundled.outputFiles[0]!.text, { minifyWhitespace: true, minifySyntax: true, minifyIdentifiers: false, target: "es2020", supported: { "async-await": false } });
  return min.code;
}

test("the compiled client fits its byte budget, raw and gzip", { timeout: 120_000 }, async () => {
  const code = await paseoCompile(shipped);
  const raw = Buffer.byteLength(code), gzip = gzipSync(code).length;
  assert.ok(raw <= CLIENT_BUDGET.raw, `compiled client ${raw} bytes, budget ${CLIENT_BUDGET.raw}`);
  assert.ok(gzip <= CLIENT_BUDGET.gzip, `compiled client ${gzip} gzip bytes, budget ${CLIENT_BUDGET.gzip}`);
});

test("the shipped entry reads each external once, into one namespace, and imports nothing by name", () => {
  const imports = [...shipped.matchAll(/^import\s+(.*?)\s+from\s+"([^"]+)";$/gm)];
  assert.ok(imports.length > 0, "the entry still imports the host's modules");
  for (const [line, what] of imports) assert.match(what!, /^\* as [\w$]+$/, `a named import survives (Paseo's compile would spell its module name at every use): ${line}`);
  const from = imports.map(m => m[2]);
  assert.equal(new Set(from).size, from.length, "one import per external");
});

test("the shipped entry's own names are minified", () => {
  // A long internal name in the bundle means minifyIdentifiers was dropped. Exported names, the host's (`_e2.useMemo`)
  // and object keys stay; a top-level function of ours never does.
  assert.doesNotMatch(shipped, /\bfunction (buildHome|createPaseoWorkspaces|reportDrop)\b/);
});
