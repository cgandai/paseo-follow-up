// The client Paseo compiles from the shipped entry stays inside its byte budget, and its names are short (P2: the
// shipped entry is identifier-minified and reads each external once, scripts/build-client.mjs). Measured on what the
// phone actually evaluates: the shipped entry compiled the way Paseo compiles a plugin's client (compiler-build.js:
// a cjs bundle, then a whitespace and syntax minify with identifiers kept).
import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, transform } from "esbuild";
// @ts-expect-error: a plain .mjs build script, no types
import { buildClientEntry, CLIENT_EXTERNALS, stripTranslatorNotes } from "../scripts/build-client.mjs";
import * as babel from "@babel/core";
import { englishText, textNotes } from "../shared/i18n";
import { tempDir } from "./support/store-temp-dir";

/**
 * Bytes of the compiled client, raw and gzip. 2026-12-16 at this budget's change: 2,276,214 raw / 700,141 gzip
 * (unminified it was 3,071,864 / 789,374). Raise a budget only with the reason in the PR.
 * 2026-12-17 (PR #900, a-list-carries-live-work): main 2,445,084 / 745,356, with the PR 2,453,735 / 748,250. The client
 * projects a read's whole workspace into the lite list form itself (shared/list.ts listEntry -> shared/lite-list.ts
 * liteHistory, schemas for patches), +8,651 / +2,894; raised to cover that, not to restore headroom.
 * 2026-12-17 (translator notes stripped, invariant 1027): 2,461,256 / 750,132 on main, 2,309,677 / 721,605 with every
 * `[English, note]` leaf cut to `[English]` (-151,579 / -28,527). The budget is not lowered here: the per-PR delta
 * check judges each PR's growth against its base, so the freed bytes are not headroom a change can fill unnoticed.
 */
export const CLIENT_BUDGET = { raw: 2_465_000, gzip: 755_000 };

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

const compiled = await paseoCompile(shipped);

test("the compiled client fits its byte budget, raw and gzip", { timeout: 120_000 }, async () => {
  const code = compiled;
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

/** The compiled client with its string escapes read back, so text is compared as the phone sees it. */
const unescaped = compiled.replace(/\\u\{([0-9a-f]+)\}|\\u([0-9a-f]{4})|\\x([0-9a-f]{2})|\\(.)/gi, (_, cp, u, x, ch) =>
  cp || u || x ? String.fromCodePoint(parseInt(cp || u || x, 16)) : ({ n: "\n", t: "\t", r: "\r" } as Record<string, string>)[ch] ?? ch);

test("translator notes never ship: no note reaches the compiled client, every English string does (invariant 1027)", () => {
  const notes = Object.entries(textNotes());
  assert.ok(notes.length > 1000, "the tables still carry their notes in source, for npm run i18n:export");
  const shipped = notes.filter(([, note]) => unescaped.includes(note)).map(([key]) => key);
  assert.deepEqual(shipped, [], "notes in the compiled client: strip them in scripts/build-client.mjs (stripTranslatorNotes)");
  const leaves = (o: object): string[] => Object.values(o).flatMap(v => typeof v === "string" ? [v] : leaves(v));
  const missing = leaves(englishText()).filter(text => !unescaped.includes(text));
  assert.deepEqual(missing, [], "English the client lost with its notes");
});

test("stripping a table's notes leaves its English unchanged and only cuts notes", { timeout: 60_000 }, async () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const out = await build({ entryPoints: [`${root}shared/i18n.ts`], bundle: true, format: "esm", platform: "neutral", write: false,
    logLevel: "silent", external: CLIENT_EXTERNALS, plugins: [stripTranslatorNotes(babel)] });
  const stripped = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0]!.text).toString("base64")}`) as typeof import("../shared/i18n");
  assert.deepEqual(stripped.englishText(), englishText());
  assert.ok(Object.values(stripped.textNotes()).every(note => note === undefined), "every note is gone");
});

test("a text leaf that isn't two plain strings fails the client build instead of shipping its note", async t => {
  const dir = await tempDir(t, "follow-up-text-");
  await mkdir(join(dir, "shared", "text"), { recursive: true });
  const area = join(dir, "shared", "text", "acme.ts");
  await writeFile(area, `import { texts } from "./define";\nconst lead = "Shown on the made-up Acme screen";\nexport default texts(() => ({ acme: { title: ["Acme", lead + " as its title."] } }));\n`);
  const bundle = () => build({ entryPoints: [area], bundle: true, format: "esm", write: false, logLevel: "silent", external: ["./define"], plugins: [stripTranslatorNotes(babel)] });
  await assert.rejects(bundle(), /two plain string literals/);
  await writeFile(area, `import { texts } from "./define";\nexport default texts(() => ({ acme: { title: ["Acme", \`Shown on the made-up Acme screen as its title.\`] } }));\n`);
  assert.doesNotMatch((await bundle()).outputFiles[0]!.text, /made-up Acme screen/, "a plain template note is cut too");
  // A leaf held in a variable is type-valid, but no property walk sees it as a leaf: the table walk fails it.
  await writeFile(area, `import { texts } from "./define";\nconst title = ["Acme", "Shown on the made-up Acme screen as its title."] as const;\nexport default texts(() => ({ acme: { title } }));\n`);
  await assert.rejects(bundle(), /written in place/);
  await writeFile(area, `import { texts } from "./define";\nconst more = { title: ["Acme", "Shown on the made-up Acme screen as its title."] } as const;\nexport default texts(() => ({ acme: { ...more } }));\n`);
  await assert.rejects(bundle(), /plain `key: value` entries/);
  await writeFile(area, `export const acme = { title: ["Acme", "Shown on the made-up Acme screen as its title."] };\n`);
  await assert.rejects(bundle(), /exports default texts/);
});
