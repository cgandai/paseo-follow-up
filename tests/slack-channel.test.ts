// The Slack channel (docs/channels.md#slack): connect from secret files, the one-user rule (invariant 1110.2,
// `slack-answers-one-user`), status, disconnect. Against a local fake; every id, name and token is invented.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SlackChannel, type SlackMessage, type SlackPress } from "../server/slack";
import { slackDmLink, slackManifest, slackSenderIs, BOT_SCOPES } from "../shared/slack";
import { dmEvent, FAKE_APP, FAKE_BOT_USER, FAKE_DEVELOPER, FAKE_TEAM, fakeSlack, pressPayload, type FakeSlack } from "./support/fake-slack";
import { tempDir } from "./support/store-temp-dir";
import { until } from "./support/until";

async function rig(t: { after(fn: () => unknown): void }, fake: FakeSlack) {
  const dir = await tempDir(t as never, "slack-chan-");
  const secrets = join(dir, "secrets"); await mkdir(join(secrets, "acme"), { recursive: true });
  const appFile = join(secrets, "acme", "SLACK_APP_TOKEN"); await writeFile(appFile, fake.appToken + "\n");
  const botFile = join(secrets, "acme", "SLACK_BOT_TOKEN"); await writeFile(botFile, fake.botToken + "\n");
  const messages: SlackMessage[] = [], presses: SlackPress[] = [], logs: string[] = [];
  const channel = new SlackChannel({ directory: join(dir, "slack"), secretsDirectory: secrets, base: fake.base, log: l => logs.push(l),
    onMessage: async m => { messages.push(m); }, onPress: async p => { presses.push(p); }, socket: { backoff: { min: 20, max: 200 }, helloMs: 2_000 } });
  t.after(() => channel.stop());
  return { dir, secrets, appFile, botFile, channel, messages, presses, logs };
}

test("slack channel: connect reads both secret files once, keeps 0600 copies, and status never carries a token", async t => {
  const fake = await fakeSlack(); t.after(() => fake.close());
  const r = await rig(t, fake);
  r.channel.start();
  const before = await r.channel.status();
  assert.equal(before.connected, false);
  assert.equal(before.transport.state, "off");
  const s = await r.channel.connect({ app_token_file: r.appFile, bot_token_file: r.botFile, user: FAKE_DEVELOPER });
  assert.equal(s.connected, true);
  assert.deepEqual(s.team, FAKE_TEAM);
  assert.equal(s.user, FAKE_DEVELOPER);
  await until(async () => (await r.channel.status()).app !== null, "connected, with the app id");
  const after = await r.channel.status();
  assert.equal(after.app, FAKE_APP, "the app id comes from Slack's hello");
  assert.equal(after.dmLink, `slack://app?team=${FAKE_TEAM.id}&id=${FAKE_APP}&tab=messages`);
  assert.ok(!JSON.stringify(after).includes(fake.appToken) && !JSON.stringify(after).includes(fake.botToken), "no token in status");
  for (const f of ["app-token", "bot-token"]) assert.equal((await stat(join(r.dir, "slack", f))).mode & 0o777, 0o600);
  assert.ok(!(await readFile(join(r.dir, "slack", "line.json"), "utf8")).includes("xox"), "the line file holds no token");
});

test("slack channel: connect refuses a file outside the secrets folder, a wrong shape, and a token Slack refuses, never echoing it", async t => {
  const fake = await fakeSlack(); t.after(() => fake.close());
  const r = await rig(t, fake);
  const outside = join(r.dir, "loose-token"); await writeFile(outside, fake.appToken);
  await assert.rejects(r.channel.connect({ app_token_file: outside, bot_token_file: r.botFile }), /request_secrets/);
  await assert.rejects(r.channel.connect({ app_token_file: r.botFile, bot_token_file: r.botFile }), /app-level token/);
  const wrong = join(r.secrets, "acme", "WRONG"); await writeFile(wrong, `xoxb-9999999999-${"z".repeat(24)}`);
  await assert.rejects(r.channel.connect({ app_token_file: r.appFile, bot_token_file: wrong }), (e: Error) => /invalid_auth/.test(e.message) && !e.message.includes("zzzz"));
  await assert.rejects(r.channel.connect({ app_token_file: r.appFile, bot_token_file: r.botFile, user: "dana" }), /member id/);
  assert.equal((await r.channel.status()).connected, false);
});

// slack-answers-one-user: exactly one member in one workspace, in a DM. Everything else: no processing, no reply, a count.
test("slack-answers-one-user: only the configured member's DM in the bot's workspace goes on; the rest is counted with no reply", async t => {
  const fake = await fakeSlack(); t.after(() => fake.close());
  const r = await rig(t, fake);
  r.channel.start();
  await r.channel.connect({ app_token_file: r.appFile, bot_token_file: r.botFile, user: FAKE_DEVELOPER });
  await until(async () => (await r.channel.status()).transport.state === "connected");
  const strangers = [
    dmEvent("from a coworker", { user: "U0OTHER0099" }),
    dmEvent("same id, other workspace", { team: "T0ELSEWHERE" }),
    dmEvent("in a channel", { channel_type: "channel", channel: "C0ACMEGEN1" }),
    dmEvent("in a group DM", { channel_type: "mpim", channel: "G0ACMEMP01" }),
    dmEvent("a bot", { user: "U0SOMEBOT1", bot_id: "B0OTHER001" }),
    dmEvent("an edit", { subtype: "message_changed" }),
  ];
  for (const e of strangers) fake.push("events_api", e);
  fake.push("interactive", pressPayload("qa:x:a", { user: "U0OTHER0099" }));
  fake.push("events_api", dmEvent("echo of the app", { user: FAKE_BOT_USER }));
  fake.push("events_api", dmEvent("hello from the developer"));
  fake.push("interactive", pressPayload("qa:x:b"));
  await until(() => r.messages.length === 1 && r.presses.length === 1, "the developer's message and press");
  await until(async () => (await r.channel.status()).dropped === strangers.length + 1, "every stranger counted");
  assert.equal(r.messages[0].text, "hello from the developer");
  assert.equal(r.presses[0].value, "qa:x:b");
  assert.equal(fake.posts().length, 0, "nobody is answered by the channel itself");
});

test("slack-answers-one-user: with no member set, nothing goes on, not even from the workspace", async t => {
  const fake = await fakeSlack(); t.after(() => fake.close());
  const r = await rig(t, fake);
  r.channel.start();
  await r.channel.connect({ app_token_file: r.appFile, bot_token_file: r.botFile });
  await until(async () => (await r.channel.status()).transport.state === "connected");
  fake.push("events_api", dmEvent("before a member is set"));
  await until(async () => (await r.channel.status()).dropped === 1);
  assert.equal(r.messages.length, 0);
  await r.channel.setUser(FAKE_DEVELOPER);
  fake.push("events_api", dmEvent("after"));
  await until(() => r.messages.length === 1);
});

test("slack-answers-one-user: the rule itself, over every sender shape", () => {
  const line = { user: FAKE_DEVELOPER, team: FAKE_TEAM.id };
  const users = [FAKE_DEVELOPER, "U0OTHER0099", null, undefined, ""];
  const teams = [FAKE_TEAM.id, "T0ELSEWHERE", null, undefined];
  for (const user of users) for (const team of teams) for (const im of [true, false]) for (const bot of [true, false]) {
    const want = user === FAKE_DEVELOPER && team === FAKE_TEAM.id && im && !bot ? "developer" : "other";
    assert.equal(slackSenderIs({ user, team, im, bot }, line), want, JSON.stringify({ user, team, im, bot }));
    assert.equal(slackSenderIs({ user, team, im, bot }, { user: null, team: FAKE_TEAM.id }), "other", "no member set: nobody");
  }
});

test("slack channel: disconnect deletes the copies and closes the socket", async t => {
  const fake = await fakeSlack(); t.after(() => fake.close());
  const r = await rig(t, fake);
  r.channel.start();
  await r.channel.connect({ app_token_file: r.appFile, bot_token_file: r.botFile, user: FAKE_DEVELOPER });
  await until(async () => (await r.channel.status()).transport.state === "connected");
  const s = await r.channel.disconnect();
  assert.equal(s.connected, false);
  await until(() => fake.open() === 0, "the socket closed");
  await assert.rejects(stat(join(r.dir, "slack", "app-token")));
  await assert.rejects(stat(join(r.dir, "slack", "bot-token")));
});

test("slack manifest: generic, Socket Mode, the minimum scopes and no names", () => {
  const m = JSON.parse(slackManifest());
  assert.equal(m.settings.socket_mode_enabled, true);
  assert.equal(m.settings.interactivity.is_enabled, true);
  assert.deepEqual(m.oauth_config.scopes.bot, [...BOT_SCOPES]);
  assert.deepEqual([...BOT_SCOPES], ["chat:write", "im:history", "files:read"], "answers, the DMs, the developer's clips: nothing more");
  assert.deepEqual(m.settings.event_subscriptions.bot_events, ["message.im"]);
  // The DM works only with the Messages tab on (and writable) and the message.im event subscribed.
  assert.equal(m.features.app_home.messages_tab_enabled, true);
  assert.equal(m.features.app_home.messages_tab_read_only_enabled, false);
  assert.ok(!("redirect_urls" in m.oauth_config) && !("request_url" in m.settings.event_subscriptions), "no public URL anywhere");
  assert.equal(slackDmLink(null, FAKE_APP), null);
  assert.equal(slackDmLink(FAKE_TEAM.id, "not-an-app"), null);
});

test("slack api: Slack's answer is a typed result: the body when ok, else the refusal's code, never a raw field read", async () => {
  const { slackReply } = await import("../server/slack-api");
  assert.deepEqual(slackReply<{ ok: true; url: string }>({ ok: true, url: "wss://example.invalid/x" }), { body: { ok: true, url: "wss://example.invalid/x" } });
  assert.deepEqual(slackReply({ ok: false, error: "ratelimited" }), { refused: "ratelimited" });
  assert.deepEqual(slackReply({ ok: false }), { refused: null }, "no code: the HTTP status text names it");
  assert.deepEqual(slackReply({ ok: false, error: 42 }), { refused: null }, "a code that isn't text is no code");
  assert.deepEqual(slackReply(null), { refused: null }, "an answer that wasn't JSON");
  assert.deepEqual(slackReply("<html>"), { refused: null });
});
