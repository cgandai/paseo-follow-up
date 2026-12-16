import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { lazySchema, isLazySchema, unwrapLazySchema, builtSchemas } from "../shared/lazy-schema.ts";
import { z } from "zod";

// schemas-build-on-first-use (shared/lazy-schema.ts). The phone app evaluates the client bundle from source with
// Hermes (no JIT): building every zod schema and compiling the top-level code that builds them were most of
// Follow-up's start there. Every top-level schema in shared/ and client/ is lazySchema(() => ...), built on first use.

const run = (code: string) => execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { encoding: "utf8" }).trim();
const sources = (dir: string): string[] => readdirSync(dir, { recursive: true, encoding: "utf8" })
  .filter(f => /\.(ts|tsx)$/.test(f) && !f.endsWith(".d.ts")).map(f => `${dir}/${f}`);

test("schemas-build-on-first-use: importing every shared module builds no schema", () => {
  const files = sources("shared").filter(f => f !== "shared/lazy-schema.ts");
  const out = run(`
    for (const f of ${JSON.stringify(files)}) await import("./" + f);
    const { builtSchemas } = await import("./shared/lazy-schema.ts");
    console.log(JSON.stringify({ built: builtSchemas() }));`);
  assert.equal(JSON.parse(out.split("\n").at(-1)!).built, 0, "a module builds a schema at load: wrap it in lazySchema(() => ...), or read it inside a function");
});

test("schemas-build-on-first-use: no top-level schema is declared eagerly in shared/ or client/", () => {
  const eager = [...sources("shared"), ...sources("client")].flatMap(file => readFileSync(file, "utf8").split("\n")
    .filter(l => /^(export )?const \w+(: [^=]+)? = z\./.test(l)).map(l => `${file}: ${l.slice(0, 120)}`));
  assert.deepEqual(eager, [], "declare a top-level schema with lazySchema(() => z...)");
});

test("schemas-build-on-first-use: a stand-in behaves as the schema it builds", () => {
  const before = builtSchemas();
  const inner = lazySchema(() => z.object({ id: z.string(), n: z.number().optional() }));
  const kind = lazySchema(() => z.discriminatedUnion("type", [z.object({ type: z.literal("a"), a: inner }), z.object({ type: z.literal("b") })]));
  assert.equal(builtSchemas(), before, "declaring builds nothing");
  assert.ok(isLazySchema(inner) && !isLazySchema(z.string()), "isLazySchema tells a stand-in apart and builds nothing");
  assert.deepEqual(kind.parse({ type: "a", a: { id: "x" } }), { type: "a", a: { id: "x" } });
  assert.equal(kind.safeParse({ type: "a", a: { id: 1 } }).success, false);
  assert.deepEqual(Object.keys(inner.shape), ["id", "n"], ".shape reads through");
  assert.deepEqual(inner.extend({ m: z.boolean() }).omit({ n: true }).parse({ id: "y", m: true }), { id: "y", m: true }, "derived schemas work");
  assert.ok(inner instanceof z.ZodObject, "instanceof reads through");
  const real = unwrapLazySchema(inner);
  assert.ok(real !== inner && !isLazySchema(real) && real.shape === inner.shape, "only identity differs; unwrapLazySchema gives the schema behind it");
  assert.equal(builtSchemas(), before + 2, "each built once");
});

test("schemas-build-on-first-use: the defaults written out match what their schemas give", async () => {
  const { BRIEF_SETTINGS_DEFAULT, briefSettingsSchema } = await import("../shared/linear-queue.ts");
  const { DEFAULT_HOME_VIEW, homeViewSchema } = await import("../shared/home-arrange.ts");
  const { DISPLAY_KEYS, displayPreferences } = await import("../shared/display.ts");
  const { BUILTIN_ACTIONS, dispatchActionSchema } = await import("../shared/dispatch.ts");
  assert.deepEqual(BRIEF_SETTINGS_DEFAULT, briefSettingsSchema.parse({}));
  assert.deepEqual(DEFAULT_HOME_VIEW, homeViewSchema.parse({}));
  assert.deepEqual(DISPLAY_KEYS, Object.keys(displayPreferences.schema.shape));
  for (const a of BUILTIN_ACTIONS) assert.equal(JSON.stringify(a), JSON.stringify(dispatchActionSchema.parse(a)), `built-in ${a.id} is what parsing it gives, keys in order`);
});
