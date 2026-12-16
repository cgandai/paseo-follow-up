import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { ListCache } from "../server/list-cache";
import { listRpc, workspacesFeed } from "../shared/contracts";
import { LIST_FINGERPRINT } from "../shared/list-fingerprint";
import { keptListSchema, keptListShape, listReplyShape, SHADOW_PARSE, trustingSchema, trustsList } from "../shared/list-trust";
import { lazySchema } from "../shared/lazy-schema";
import { FINGERPRINT_FILE, fingerprintOf, listSchemas, renderFingerprintModule } from "../scripts/list-fingerprint";
import { keptListRead, listRead, workspacesFeedRead } from "../client/list-read";
import type { State } from "../shared/model";
import { pr, snapshot, workspace } from "./fixtures";

/**
 * Invariant 908, list-trust-needs-shape-and-fingerprint: a list payload (follow.list's reply, a workspaces feed event,
 * the kept list) skips the full parse only when it passes the shape check AND carries this build's schema fingerprint;
 * anything else gets the full parse. Tests and dev builds also run the full parse beside every trusted payload and fail
 * on any difference (the shadow check), which is what every client-store test below this one exercises too.
 */

// Invented lists: several workspaces, open and merged PRs, an archived one.
const invented = (n: number): State => ({ workspaces: Array.from({ length: n }, (_, i) => workspace({
  id: `ws-${i}`, title: `Acme task ${i}`, mainAgentId: `agent-${i}`, archived: i % 5 === 4,
  updatedAt: new Date(Date.parse("2026-01-01T10:00:00Z") + i * 60_000).toISOString(),
  prs: Array.from({ length: i % 4 }, (_, k) => pr({ key: `example/app#${100 + i * 10 + k}`, number: 100 + i * 10 + k, snapshot: snapshot({ title: `Change ${i}.${k}`, state: k === 2 ? "MERGED" : "OPEN" }) })),
})) } as unknown as State);
const reply = (n: number) => { const { stampsOnly: _s, ...answer } = new ListCache().answer(invented(n)); return JSON.parse(JSON.stringify({ ...answer, error: null })); };
const counting = <S extends z.ZodType>(full: S) => {
  const calls = { n: 0 };
  const spy = Object.create(full, {
    safeParse: { value: (v: unknown) => { calls.n++; return full.safeParse(v); } },
    parseAsync: { value: async (v: unknown) => { calls.n++; return full.parseAsync(v); } },
  }) as S;
  return { spy, calls };
};

test("list-trust-needs-shape-and-fingerprint: the committed fingerprint is the one the list schemas give", () => {
  assert.equal(readFileSync(FINGERPRINT_FILE, "utf8"), renderFingerprintModule(fingerprintOf(listSchemas())), "run node scripts/build.mjs");
  assert.match(LIST_FINGERPRINT, /^[0-9a-f]{16}$/);
});

test("list-trust-needs-shape-and-fingerprint: any change to a schema's definition changes the fingerprint", () => {
  const base = () => ({ a: z.object({ id: z.string(), n: z.number().int().default(0), tags: z.array(z.string()).optional() }) });
  const fp = fingerprintOf(base());
  assert.equal(fingerprintOf(base()), fp, "the same definitions give the same fingerprint");
  assert.equal(fingerprintOf({ a: lazySchema(() => base().a) }), fp, "a lazy stand-in counts as the schema it builds");
  for (const changed of [
    z.object({ id: z.string(), n: z.number().int().default(1), tags: z.array(z.string()).optional() }),
    z.object({ id: z.string(), n: z.number().default(0), tags: z.array(z.string()).optional() }),
    z.object({ id: z.string(), n: z.number().int().default(0), tags: z.array(z.string()) }),
    z.object({ id: z.string(), n: z.number().int().default(0), tags: z.array(z.string()).optional(), extra: z.boolean() }),
    z.object({ id: z.string().transform(s => s.trim()), n: z.number().int().default(0), tags: z.array(z.string()).optional() }),
  ]) assert.notEqual(fingerprintOf({ a: changed }), fp);
});

test("list-trust-needs-shape-and-fingerprint: the worker stamps its fingerprint on every list reply and feed event", () => {
  const cache = new ListCache();
  const whole = cache.answer(invented(6));
  assert.equal(whole.fingerprint, LIST_FINGERPRINT);
  assert.equal(cache.answer(invented(5), whole.revision, { patch: true }).fingerprint, LIST_FINGERPRINT, "a delta too");
});

test("list-trust-needs-shape-and-fingerprint: a trusted payload equals its full parse (S, M, L invented lists)", () => {
  for (const n of [1, 12, 60]) {
    const r = reply(n);
    assert.ok(trustsList(r, listReplyShape), `${n}: the worker's own reply is trusted`);
    const full = (listRpc.output as z.ZodType).parse(r);
    assert.deepEqual(listRead.output.parse(r), full);
    assert.deepEqual(workspacesFeedRead.event.safeParse({ ...r, full: true, removed: r.removed ?? [] }).data, (workspacesFeed.event as z.ZodType).parse({ ...r, full: true, removed: r.removed ?? [] }));
    const kept = { revision: r.revision, entries: r.workspaces, stamps: r.reads, fingerprint: LIST_FINGERPRINT };
    assert.ok(trustsList(kept, keptListShape));
    assert.deepEqual(keptListRead.parse(kept), (keptListSchema as z.ZodType).parse(kept));
  }
});

test("list-trust-needs-shape-and-fingerprint: anything else gets the full parse", () => {
  const { spy, calls } = counting(listRpc.output as z.ZodType);
  const read = trustingSchema(spy, listReplyShape, "test", { shadow: false });
  const r = reply(4);
  read.safeParse(r); assert.equal(calls.n, 0, "trusted: no full parse");
  for (const [why, v] of [
    ["another build's fingerprint", { ...r, fingerprint: "0000000000000000" }],
    ["no fingerprint (an older worker)", { ...r, fingerprint: undefined }],
    ["a bad shape", { ...r, workspaces: [{ ...r.workspaces[0], id: 7 }] }],
    ["not an object", null],
  ] as const) {
    const before: number = calls.n;
    read.safeParse(v);
    assert.equal(calls.n, before + 1, `${why}: parsed in full`);
  }
  assert.equal(read.safeParse({ ...r, fingerprint: "0000000000000000", workspaces: [{ id: 7 }] }).success, false, "and the full parse still rejects");
  const kept = { revision: 1, entries: r.workspaces, stamps: {} };
  assert.equal(trustsList(kept, keptListShape), false, "a kept record without a fingerprint is never trusted");
  assert.equal(trustsList(r.workspaces, keptListShape), false, "nor an older client's bare array");
});

test("list-trust-needs-shape-and-fingerprint: tests and dev builds run the shadow parse and fail on any difference", async () => {
  assert.equal(SHADOW_PARSE, true, "tests run with the shadow parse on");
  const r = reply(3);
  const read = trustingSchema(listRpc.output as z.ZodType, listReplyShape, "follow.list");
  // The full parse would default `questions` to []: trusting it as is would hand readers a different list.
  const missing = { ...r, workspaces: r.workspaces.map((w: Record<string, unknown>) => { const { questions: _q, ...rest } = w; return rest; }) };
  assert.throws(() => read.safeParse(missing), /differs from its full parse/);
  await assert.rejects(read.parseAsync(missing), /differs from its full parse/);
  assert.throws(() => read.parse({ ...r, revision: 1, workspaces: [{ ...r.workspaces[0], prs: [{ bogus: true }] }] }), /fails the full parse/);
  assert.doesNotThrow(() => trustingSchema(listRpc.output as z.ZodType, listReplyShape, "x", { shadow: false }).parse(missing), "the packed build skips it");
});

test("list-trust-needs-shape-and-fingerprint: a trusting schema never changes the schema it stands in for", () => {
  const full = listRpc.output as z.ZodType;
  const before = full.safeParse;
  trustingSchema(full, listReplyShape, "x").safeParse(reply(2));
  assert.equal(full.safeParse, before);
  assert.equal(full.safeParse({ workspaces: [{ id: 1 }], error: null }).success, false, "the full schema still parses in full");
});

test("list-trust-needs-shape-and-fingerprint: only the packed client turns the shadow parse off", () => {
  assert.match(readFileSync("scripts/build-client.mjs", "utf8"), /define: \{ FOLLOW_UP_SHADOW_PARSE: "false" \}/);
});
