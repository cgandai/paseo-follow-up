import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CODE_TRIES, codeIn, redactWithin, TelegramChannel, TOKEN_FILE, type InboundMessage } from "../server/telegram";
import { riskyPattern } from "../shared/channel";
import { fakeTelegram, type FakeTelegram } from "./support/fake-telegram";
import { tempDir } from "./support/store-temp-dir";
import { until } from "./support/until";

const DANA = 7001, MALLORY = 6666;
const msg = (text: string, from = DANA, extra: Record<string, unknown> = {}) => ({ message: { message_id: Math.floor(Math.random() * 1e6), date: 1_700_000_000, chat: { id: from, type: "private" as const }, from: { id: from, is_bot: false, first_name: from === DANA ? "Dana" : "Mallory" }, text, ...extra } });

async function setup(t: { after(fn: () => unknown): void }, fake: FakeTelegram, token = fake.token) {
  const root = await tempDir(t, "tg-pair-");
  const secrets = join(root, "secrets");
  await mkdir(join(secrets, "s1"), { recursive: true });
  const secretFile = join(secrets, "s1", "TELEGRAM_BOT_TOKEN");
  await writeFile(secretFile, token + "\n", { mode: 0o600 });
  const got: InboundMessage[] = [];
  const logs: string[] = [];
  const channel = new TelegramChannel({ directory: join(root, "telegram"), secretsDirectory: secrets, base: fake.base, onMessage: async m => { got.push(m); }, log: l => logs.push(l), poll: { timeoutS: 1, backoff: { min: 20, max: 100 } } });
  channel.start();
  t.after(() => channel.stop());
  return { root, secrets, secretFile, channel, got, logs };
}

test("telegram pairing: connect keeps a 0600 copy of the token and never returns it", async t => {
  const fake = await fakeTelegram(); t.after(() => fake.close());
  const { root, secretFile, channel } = await setup(t, fake);
  assert.equal((await channel.status()).connected, false);
  const status = await channel.connect(secretFile);
  assert.equal(status.connected, true);
  assert.equal(status.bot, "@acme_assistant_bot");
  assert.ok(!JSON.stringify(status).includes(fake.token), "status never carries the token");
  const kept = join(root, "telegram", TOKEN_FILE);
  assert.equal((await stat(kept)).mode & 0o777, 0o600);
  assert.equal((await readFile(kept, "utf8")).trim(), fake.token);
  const pairing = await readFile(join(root, "telegram", "pairing.json"), "utf8");
  assert.ok(!pairing.includes(fake.token), "pairing.json never holds the token");
  await until(() => fake.open() === 1, "polling started");
});

test("telegram pairing: connect reads only a token-shaped file under the secrets folder", async t => {
  const fake = await fakeTelegram(); t.after(() => fake.close());
  const { root, secrets, channel } = await setup(t, fake);
  const outside = join(root, "elsewhere.txt");
  await writeFile(outside, fake.token);
  await assert.rejects(channel.connect(outside), /secrets folder/);
  const link = join(secrets, "s1", "LINK");
  await symlink(outside, link);
  await assert.rejects(channel.connect(link), /secrets folder/, "a link out of the folder is refused");
  const notToken = join(secrets, "s1", "OTHER");
  await writeFile(notToken, "hello");
  await assert.rejects(channel.connect(notToken), /doesn't look like a bot token/);
  assert.equal((await channel.status()).connected, false);
});

test("telegram pairing: a refused token isn't kept, and the error never shows it", async t => {
  const fake = await fakeTelegram(); t.after(() => fake.close());
  const wrong = "1234:abcdefghijklmnopqrstuvwxyz0123456789";
  const { root, secretFile, channel } = await setup(t, fake, wrong);
  const error = await channel.connect(secretFile).then(() => null, (e: Error) => e);
  assert.match(String(error?.message), /didn't accept that token/);
  assert.ok(!String(error?.message).includes(wrong));
  await assert.rejects(stat(join(root, "telegram", TOKEN_FILE)));
});

test("telegram pairing: the one-time code pairs its sender; strangers are dropped and counted, never answered", async t => {
  const fake = await fakeTelegram(); t.after(() => fake.close());
  const { secretFile, channel, got } = await setup(t, fake);
  await channel.connect(secretFile);
  await until(() => fake.open() === 1);
  fake.push(msg("hi, who is this?", MALLORY));
  await until(async () => (await channel.status()).dropped === 1);
  const { pairing } = await channel.pair();
  assert.ok(pairing?.code && pairing.link === `https://t.me/acme_assistant_bot?start=${pairing.code}`);
  fake.push(msg(`/start ${pairing.code}`));
  await until(async () => (await channel.status()).paired.length === 1);
  const status = await channel.status();
  assert.deepEqual(status.paired.map(p => p.name), ["Dana"]);
  assert.equal(status.pairing, null, "a used code is gone");
  await until(() => fake.sent.length === 1, "the pairing reply");
  assert.deepEqual(fake.sent.map(m => m.chat.id), [DANA], "only the paired developer hears back");
  fake.push(msg("ship the fix", DANA));
  fake.push(msg(pairing.code, MALLORY));
  await until(() => got.length === 1);
  await until(async () => (await channel.status()).dropped === 2, "a reused code pairs nobody");
  assert.equal(got[0].message.text, "ship the fix");
  assert.equal(got[0].channel, "telegram");
  assert.equal((await channel.status()).paired.length, 1);
});

test("telegram pairing: group chats, bots and expired or guessed codes never pair", async t => {
  const fake = await fakeTelegram(); t.after(() => fake.close());
  const { secretFile, channel } = await setup(t, fake);
  await channel.connect(secretFile);
  const { pairing } = await channel.pair();
  fake.push({ message: { ...msg(pairing!.code).message, chat: { id: -100, type: "group" } } });
  fake.push({ message: { ...msg(pairing!.code).message, from: { id: 9, is_bot: true, first_name: "Other bot" } } });
  // Five wrong guesses void the code, so the right one after them fails too.
  for (let i = 0; i < CODE_TRIES; i++) fake.push(msg("ZZZZZZ", MALLORY));
  fake.push(msg(pairing!.code, MALLORY));
  await until(async () => (await channel.status()).dropped === CODE_TRIES + 3);
  assert.equal((await channel.status()).paired.length, 0);
});

test("telegram pairing: another bot resets pairing; disconnect deletes the token and stops polling", async t => {
  const fake = await fakeTelegram(); t.after(() => fake.close());
  const { root, secrets, secretFile, channel } = await setup(t, fake);
  await channel.connect(secretFile);
  const { pairing } = await channel.pair();
  fake.push(msg(pairing!.code));
  await until(async () => (await channel.status()).paired.length === 1);
  // The same bot again keeps pairing.
  await channel.connect(secretFile);
  assert.equal((await channel.status()).paired.length, 1);
  // Another bot (a new token) resets it.
  const other = await fakeTelegram({ token: "5151:another-fake-token-for-the-tests-xyz", bot: { id: 5151, is_bot: true, first_name: "Other", username: "acme_other_bot" } });
  t.after(() => other.close());
  const second = new TelegramChannel({ directory: join(root, "telegram"), secretsDirectory: secrets, base: other.base, poll: { timeoutS: 1 } });
  const otherFile = join(secrets, "s1", "OTHER_TOKEN");
  await writeFile(otherFile, other.token);
  await channel.stop();
  const status = await second.connect(otherFile);
  assert.equal(status.bot, "@acme_other_bot");
  assert.equal(status.paired.length, 0, "pairing resets when the bot changes");
  const off = await second.disconnect();
  assert.deepEqual([off.connected, off.bot, off.paired.length], [false, null, 0]);
  await assert.rejects(stat(join(root, "telegram", TOKEN_FILE)), "the kept copy is deleted");
  await second.stop();
});

test("telegram pairing: the code is read the way people type it", () => {
  assert.equal(codeIn("/start K7M2QX"), "K7M2QX");
  assert.equal(codeIn("/start@acme_assistant_bot k7m2qx"), "K7M2QX");
  assert.equal(codeIn("k7m-2qx"), "K7M2QX");
  assert.equal(codeIn("hello there"), null);
  assert.equal(codeIn("K7M2Q0"), null, "0 isn't in the alphabet");
});

test("telegram token: only the channel reads the kept copy; sync, transfer and reports never touch telegram/", async () => {
  const { readdir } = await import("node:fs/promises");
  const files = ["index.server.ts", ...(await readdir("server")).filter(f => /\.(ts|mjs)$/.test(f)).map(f => `server/${f}`),
    ...(await readdir("server/report-issue")).map(f => `server/report-issue/${f}`), ...(await readdir("shared")).filter(f => /\.(ts|mjs)$/.test(f)).map(f => `shared/${f}`)];
  const readers: string[] = [];
  for (const f of files) {
    const text = await readFile(f, "utf8");
    if (/TOKEN_FILE|telegram\/token|"token"\)/.test(text) && /telegram/i.test(text)) readers.push(f);
  }
  assert.deepEqual(readers.sort(), ["server/telegram.ts"], "only the channel names the kept token");
  for (const f of ["server/settings-sync.ts", "shared/settings-sync.ts", "shared/workspace-transfer.ts", "server/report-issue-adapter.ts", "server/report-send.ts", "server/report-local.ts", ...(await readdir("server/report-issue")).map(f => `server/report-issue/${f}`)]) {
    assert.ok(!/telegram/i.test(await readFile(f, "utf8")), `${f} never reads the Telegram folder`);
  }
});

test("telegram redaction: off by default, the token always cut out, rules apply only while on and survive a restart and disconnect", async t => {
  const fake = await fakeTelegram(); t.after(() => fake.close());
  const { root, secrets, secretFile, channel } = await setup(t, fake);
  await channel.connect(secretFile);
  const before = await channel.status();
  assert.deepEqual(before.redaction, { enable_redaction: false, rules: [] }, "off, no rules, no exclusions by default");
  assert.match(before.privacy, /cloud chats, not end-to-end encrypted/);
  // Off: the words go as written, but the token never does.
  assert.equal(await channel.outgoing(`ticket ACME-42 is done; token ${fake.token}`), "ticket ACME-42 is done; token <token>");
  await assert.rejects(channel.setRedaction({ rules: [{ pattern: "(", replace: "x" }] }), "a broken pattern is refused, nothing kept");
  await channel.setRedaction({ enable_redaction: true, rules: [{ pattern: "ACME-\\d+", replace: "[issue]" }, { pattern: "dana@example\\.com", ignoreCase: true }] });
  assert.equal(await channel.outgoing("ACME-42 for DANA@example.com"), "[issue] for [redacted]");
  // Kept server side: a new channel on the same folder reads it back, and disconnect keeps it.
  const again = new TelegramChannel({ directory: join(root, "telegram"), secretsDirectory: secrets, base: fake.base });
  assert.equal((await again.redaction()).rules.length, 2);
  await channel.disconnect();
  assert.equal((await channel.status()).redaction.enable_redaction, true);
  await channel.setRedaction({ enable_redaction: false });
  assert.equal(await channel.outgoing("ACME-42"), "ACME-42", "off again: rules kept, not applied");
  assert.equal((await channel.redaction()).rules.length, 2);
});

test("telegram redaction: a ReDoS pattern is refused when set, and a slow rule at send time drops the message, never stalls", async t => {
  // Known catastrophic patterns, refused by the set-time check; ordinary ones pass.
  for (const p of ["(a+)+$", "(a|aa)*b", "(\\w+\\s?)*$", "^(a*)*$", "(x+x+)+y", "(a)\\1"]) assert.equal(riskyPattern(p), true, p);
  for (const p of ["ACME-\\d+", "dana@example\\.com", "(?:ACME|DEMO)-\\d+", "[a-z]+-\\d{2,4}", "\\b(token|key)\\b"]) assert.equal(riskyPattern(p), false, p);
  const fake = await fakeTelegram(); t.after(() => fake.close());
  const { secretFile, channel, logs } = await setup(t, fake);
  await channel.connect(secretFile);
  await assert.rejects(channel.setRedaction({ enable_redaction: true, rules: [{ pattern: "(a+)+$" }] }), /exponential time/);
  await assert.rejects(channel.setRedaction({ rules: [{ pattern: "a".repeat(201) }] }), "too long");
  await assert.rejects(channel.setRedaction({ rules: Array.from({ length: 21 }, (_, i) => ({ pattern: `r${i}` })) }), "too many rules");
  assert.deepEqual((await channel.redaction()).rules, [], "nothing kept from a refused change");
  // Past the static check (a rule written to the file by hand): the time limit holds. 30 a's then a b take minutes
  // to backtrack without it.
  const evil = { enable_redaction: true, rules: [{ pattern: "(a+)+$", replace: "x" }] };
  const started = Date.now();
  assert.throws(() => redactWithin("a".repeat(30) + "b", evil, 50), /timed out/i);
  assert.ok(Date.now() - started < 2_000, "stopped at the limit");
  (channel as unknown as { redactionKept: unknown }).redactionKept = evil;
  assert.equal(await channel.outgoing("a".repeat(30) + "b"), null, "fail closed: not sent unchecked");
  assert.ok(logs.some(l => l.includes("redaction rule failed")) && !logs.some(l => l.includes("a".repeat(30))), "logged without the words");
});
