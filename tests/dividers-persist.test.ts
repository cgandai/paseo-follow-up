import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { DISPLAY_KEYS, displayPreferences } from "../shared/display";
import { SETTING_SCOPE } from "../shared/settings-sync";
import { SPLIT_FIELDS, splitFraction } from "../shared/split";
import { INDEX_SPLIT } from "../shared/view-r";
import { INDEX_FRACTION_KEY, isViewKey, readSplitSeed, splitSeedKey, writeSplitSeed, type KeyValue } from "../shared/settings-nav";

/**
 * every-divider-is-saved (2026-12-20, the developer: "remember the placement of the divider in the middle between the
 * PR list and the PR itself, so when I drag it it stays there"). The Pull requests page drew its ResizableSplit with
 * `fraction={undefined}` and `onCommit={() => undefined}`, so a drag was dropped on release and every reload drew the
 * default again. Every divider now goes through DisplaySplit (client/display-split.tsx): its share is a Display field
 * listed in SPLIT_FIELDS, saved per developer on the host when the drag ends and restored on load.
 */
const root = join(import.meta.dirname, "..");
const memory = (): KeyValue => { const m = new Map<string, string>(); return { get: k => m.get(k) ?? null, set: (k, v) => { m.set(k, v); } }; };

async function clientSources(): Promise<[string, string][]> {
  const out: [string, string][] = [["index.client.tsx", await readFile(join(root, "index.client.tsx"), "utf8")]];
  for (const f of await readdir(join(root, "client"))) if (/\.tsx?$/.test(f)) out.push([`client/${f}`, await readFile(join(root, "client", f), "utf8")]);
  return out;
}

test("every-divider-is-saved: no client layout draws a ResizableSplit except DisplaySplit, which saves it", async () => {
  const raw = (await clientSources()).filter(([f, src]) => f !== "client/split.tsx" && f !== "client/display-split.tsx" && /<ResizableSplit\b/.test(src)).map(([f]) => f);
  assert.deepEqual(raw, [], "draw the divider through DisplaySplit with a Display field in SPLIT_FIELDS, so a drag is saved");
});

test("every-divider-is-saved: each DisplaySplit names its own field in SPLIT_FIELDS, and each field has one divider", async () => {
  const used: string[] = [];
  for (const [f, src] of await clientSources()) {
    for (const m of src.matchAll(/<DisplaySplit\b[^>]*?\bfield="([a-z_]+)"/gs)) used.push(m[1]);
    assert.doesNotMatch(src, /onCommit=\{\(\) => undefined\}/, `${f}: a divider that drops its drag`);
  }
  assert.deepEqual([...used].sort(), Object.keys(SPLIT_FIELDS).sort(), "one DisplaySplit per field, and no field without its divider");
});

test("every-divider-is-saved: the Pull requests page's divider is the Display field prs_pane_fraction", async () => {
  const src = await readFile(join(root, "client/prs.tsx"), "utf8");
  assert.match(src, /<DisplaySplit\b[^>]*field="prs_pane_fraction"/s);
});

test("every-divider-is-saved: each field is an optional, clamped Display fraction with no schema default, the developer's own", () => {
  const schema = displayPreferences.schema;
  for (const [field, [lo, hi]] of Object.entries(SPLIT_FIELDS)) {
    assert.ok(DISPLAY_KEYS.includes(field), `${field}: set_display and display_settings take it`);
    assert.equal(SETTING_SCOPE.display[field as keyof typeof SETTING_SCOPE.display], "yours", `${field}: follows the developer to another host`);
    assert.ok(!(field in schema.parse({})), `${field}: unset stays unset (no schema default)`);
    const mid = Number(((lo + hi) / 2).toFixed(3));
    assert.equal((schema.parse({ [field]: mid }) as Record<string, unknown>)[field], mid);
    assert.equal(schema.safeParse({ [field]: hi + 0.01 }).success, false, `${field}: above its range`);
    assert.equal(schema.safeParse({ [field]: lo - 0.01 }).success, false, `${field}: below its range`);
  }
  assert.deepEqual(SPLIT_FIELDS.view_index_fraction, INDEX_SPLIT.range, "the workspace view's index keeps its bounds");
});

test("every-divider-is-saved: the host's value wins; before it is read the device's last value draws, so nothing jumps", () => {
  // pushed: the Display feed or this device's own save (null: nothing yet). host: the settings read (undefined: unset or not ready).
  assert.equal(splitFraction({ pushed: null, ready: false, host: undefined, seed: 0.6 }), 0.6, "loading: this device's last share");
  assert.equal(splitFraction({ pushed: null, ready: true, host: 0.4, seed: 0.6 }), 0.4, "the host's value wins once read");
  assert.equal(splitFraction({ pushed: null, ready: true, host: undefined, seed: 0.6 }), 0.6, "never set on the host: this device's share");
  assert.equal(splitFraction({ pushed: 0.5, ready: true, host: 0.4, seed: 0.6 }), 0.5, "a push (another device, an agent, this drag) wins");
  assert.equal(splitFraction({ pushed: undefined, ready: true, host: 0.4, seed: undefined }), undefined, "nothing anywhere: the default");
});

test("every-divider-is-saved: the device seed is kept per field in the device document, clamped; the index keeps its old key", () => {
  const store = memory();
  assert.equal(splitSeedKey("view_index_fraction"), INDEX_FRACTION_KEY, "the index's per-device share from before seeds it");
  for (const field of Object.keys(SPLIT_FIELDS) as (keyof typeof SPLIT_FIELDS)[]) {
    assert.ok(isViewKey(splitSeedKey(field)), `${field}: its seed lives in the device document`);
    assert.equal(readSplitSeed(field, store), undefined);
    const [lo, hi] = SPLIT_FIELDS[field];
    writeSplitSeed(field, lo, store);
    assert.equal(readSplitSeed(field, store), lo);
    for (const bad of ["x", String(hi + 0.1), "-1", ""]) { store.set(splitSeedKey(field), bad); assert.equal(readSplitSeed(field, store), undefined, `${field}: ${bad}`); }
  }
});

test("every-divider-is-saved: DisplaySplit saves once per drag through writeDisplay and keeps the device seed", async () => {
  const src = await readFile(join(root, "client/display-split.tsx"), "utf8");
  assert.match(src, /writeDisplay\(client, \{ \[field\]: next \}\)/);
  assert.match(src, /writeSplitSeed\(field, next\)/);
  assert.match(src, /onCommit=\{state\.commit\}/, "the split's onCommit (once, on release or a key) is the only writer");
});
