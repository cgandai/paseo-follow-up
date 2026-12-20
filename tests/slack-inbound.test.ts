// The developer's Slack DMs into Follow-up (docs/channels.md#slack): batched, delivered once by key, answers in the
// thread, a reply in an agent's thread back to that agent. Against the local fake; every id and string is invented.
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import type { ChannelTarget } from "../shared/channel";
import type { SlackMessage } from "../server/slack";
import { slackApi } from "../server/slack-api";
import { SlackInbound, messageBlocks } from "../server/slack-inbound";
import { slackText } from "../server/slack-text";
import { FAKE_DEVELOPER, fakeSlack, type FakeSlack } from "./support/fake-slack";
import { tempDir } from "./support/store-temp-dir";
import { until } from "./support/until";

const DM = "D0ACMEDM01";
let n = 0;
const msg = (text: string, o: Partial<SlackMessage> = {}): SlackMessage => {
  const ts = o.ts ?? `1700000${String(++n).padStart(3, "0")}.000100`;
  return { channel: "slack", key: `ev:Ev${ts}`, dm: DM, ts, threadTs: null, user: FAKE_DEVELOPER, text, at: Date.now(), files: false, ...o };
};

async function rig(t: { after(fn: () => unknown): void }, fake: FakeSlack, o: { app?: string; fail?: () => boolean; quietMs?: number; firstMs?: number } = {}) {
  const dir = await tempDir(t as never, "slack-in-");
  const delivered: { target: ChannelTarget; text: string; key: string }[] = [];
  const api = slackApi({ token: fake.botToken, base: fake.base });
  let app = o.app ?? "appkey1";
  const make = () => new SlackInbound({
    directory: join(dir, "slack"), app: async () => app, withApi: fn => fn(api),
    deliver: async (target, text, key) => { if (o.fail?.()) throw new Error("queue down"); if (!delivered.some(d => d.key === key)) delivered.push({ target, text, key }); },
    filter: text => text.includes("SECRET") ? null : text,
    quietMs: o.quietMs ?? 200, firstMs: o.firstMs ?? 20, retryMs: 20,
  });
  const inbound = make();
  t.after(() => inbound.stop());
  return { dir, inbound, delivered, make, setApp: (a: string) => { app = a; } };
}

test("slack inbound: a lone DM goes to the Assistant once, framed as a Slack message", async t => {
  const fake = await fakeSlack(); t.after(() => fake.close());
  const r = await rig(t, fake);
  const m = msg("is the acme deploy green?");
  await r.inbound.message(m);
  await r.inbound.message(m);
  await until(() => r.delivered.length === 1, "the batch delivered");
  assert.deepEqual(r.delivered[0].target, { kind: "assistant" });
  assert.match(r.delivered[0].text, /is the acme deploy green\?/);
  assert.match(r.delivered[0].text, /slack_send/);
  assert.equal(r.delivered[0].key, `slack:appkey1:${DM}:${m.ts}-${m.ts}`);
  assert.deepEqual(await r.inbound.pending(), { items: 0, batches: 0 });
});

test("slack inbound: a stream of thoughts within the quiet window is one input", async t => {
  const fake = await fakeSlack(); t.after(() => fake.close());
  const r = await rig(t, fake, { quietMs: 150 });
  await r.inbound.message(msg("first thought"));
  await r.inbound.message(msg("second thought"));
  await r.inbound.message(msg("third thought"));
  await until(() => r.delivered.length === 1, "one batch");
  assert.match(r.delivered[0].text, /first thought[\s\S]*second thought[\s\S]*third thought/);
});

test("slack inbound: a failed delivery retries the same frozen batch under the same key", async t => {
  const fake = await fakeSlack(); t.after(() => fake.close());
  let fails = 2;
  const r = await rig(t, fake, { fail: () => fails-- > 0 });
  const m = msg("retry me");
  await r.inbound.message(m);
  await until(() => r.delivered.length === 1, "delivered after retries");
  assert.equal(r.delivered[0].key, `slack:appkey1:${DM}:${m.ts}-${m.ts}`);
});

test("slack inbound: a restart resumes a frozen batch without losing or repeating it", async t => {
  const fake = await fakeSlack(); t.after(() => fake.close());
  let down = true;
  const r = await rig(t, fake, { fail: () => down });
  await r.inbound.message(msg("survive a restart"));
  await until(async () => (await r.inbound.pending()).batches === 1, "frozen");
  r.inbound.stop();
  down = false;
  const again = r.make(); t.after(() => again.stop());
  await again.start();
  await until(() => r.delivered.length === 1, "delivered after the restart");
});

test("slack inbound: answers go in the thread at most once per key, and a reply in an agent's thread goes to that agent", async t => {
  const fake = await fakeSlack(); t.after(() => fake.close());
  const r = await rig(t, fake);
  const first = msg("how is the acme-api PR?");
  await r.inbound.message(first);
  await until(() => r.delivered.length === 1, "first delivered");
  const agent: ChannelTarget = { kind: "agent", agentId: "agent-acme-1", label: "acme-api" };
  const sent = await r.inbound.reply("*Green*, merging soon.", "answer-1", agent);
  assert.equal(sent.sent, true);
  const again = await r.inbound.reply("*Green*, merging soon.", "answer-1", agent);
  assert.equal(again.duplicate, true);
  const posts = fake.posts();
  assert.equal(posts.length, 1, "once per key");
  assert.equal(posts[0].body.thread_ts, first.ts, "in the thread of the message it answers");
  assert.equal(posts[0].body.channel, DM);

  await r.inbound.message(msg("ship it", { threadTs: first.ts }));
  await until(() => r.delivered.length === 2, "the thread reply delivered");
  assert.deepEqual(r.delivered[1].target, agent);
  await r.inbound.message(msg("new topic"));
  await until(() => r.delivered.length === 3, "top level delivered");
  assert.deepEqual(r.delivered[2].target, { kind: "assistant" });
});

test("slack inbound: the filter can drop an answer, and nothing is sent before the developer wrote", async t => {
  const fake = await fakeSlack(); t.after(() => fake.close());
  const r = await rig(t, fake);
  await assert.rejects(r.inbound.reply("hello", "k0", { kind: "assistant" }), /hasn't written/);
  await r.inbound.message(msg("hi"));
  const dropped = await r.inbound.reply("the SECRET is here", "k1", { kind: "assistant" });
  assert.equal(dropped.filtered, true);
  assert.equal(fake.posts().length, 0);
});

test("slack inbound: a file with no words gets one text-only note and goes nowhere", async t => {
  const fake = await fakeSlack(); t.after(() => fake.close());
  const r = await rig(t, fake);
  const clip = msg("", { files: true });
  await r.inbound.message(clip);
  await r.inbound.message(clip);
  await until(() => fake.posts().length === 1, "the note");
  assert.equal(fake.posts()[0].body.text, slackText.textOnly);
  assert.equal(fake.posts()[0].body.thread_ts, clip.ts);
  assert.equal(r.delivered.length, 0);
});

test("slack inbound: another app's state never carries over", async t => {
  const fake = await fakeSlack(); t.after(() => fake.close());
  const r = await rig(t, fake);
  const m = msg("before the switch");
  await r.inbound.message(m);
  await until(() => r.delivered.length === 1, "delivered");
  r.setApp("appkey2");
  assert.equal(await r.inbound.dm(), DM);
  await assert.rejects(r.inbound.reply("x", "k", { kind: "assistant" }), /hasn't written/);
});

test("slack inbound: buttons are one actions row with capped labels", () => {
  const blocks = messageBlocks("Pick one", [{ text: "A".repeat(90), data: "qa:tok:a" }, { text: "Later", data: "qa:tok:b" }]);
  assert.equal(blocks.length, 2);
  const els = (blocks[1] as { elements: { text: { text: string }; value: string }[] }).elements;
  assert.equal(els[0].text.text.length, 75);
  assert.equal(els[1].value, "qa:tok:b");
});

test("slack inbound: a press reaches the decisions once, and a refusal goes in the decision's thread", async t => {
  const fake = await fakeSlack(); t.after(() => fake.close());
  const dir = await tempDir(t as never, "slack-in-");
  const pressed: string[] = [];
  const api = slackApi({ token: fake.botToken, base: fake.base });
  const inbound = new SlackInbound({
    directory: join(dir, "slack"), app: async () => "appkey1", withApi: fn => fn(api), deliver: async () => undefined,
    decide: { press: async (_dm, value) => { pressed.push(value); return pressed.length > 1 ? "Already answered." : "Sent: A"; }, claims: async () => false, typed: async () => null },
  });
  t.after(() => inbound.stop());
  const press = { channel: "slack" as const, key: "in:trig1", dm: DM, ts: "1700000999.000100", user: FAKE_DEVELOPER, value: "qa:tok:A" };
  await inbound.press(press);
  await inbound.press(press);
  assert.deepEqual(pressed, ["qa:tok:A"], "once per press");
  assert.equal(fake.posts().length, 0, "an accepted press says nothing (the message is rewritten instead)");
  await inbound.press({ ...press, key: "in:trig2" });
  assert.equal(fake.posts().length, 1);
  assert.equal(fake.posts()[0].body.thread_ts, press.ts);
  assert.equal(fake.posts()[0].body.text, "Already answered.");
});
