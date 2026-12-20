// Slack voice clips (docs/channels.md#slack-voice, invariant 1110.2): only the developer's clips are fetched, WebM/Opus
// decodes in process, MP4/AAC through ffmpeg (argument array, killed on timeout, checked once), the size cap holds by
// declared size and while streaming. Against the local fake Slack and a fake ffmpeg; every id and string is invented.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn as nodeSpawn } from "node:child_process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SlackChannel, clipOf, MissingFilesScope, type SlackMessage } from "../server/slack";
import { SlackInbound } from "../server/slack-inbound";
import { slackApi } from "../server/slack-api";
import { slackText } from "../server/slack-text";
import { ffmpegRunner, NeedsFfmpeg, transcribeClip, type Ffmpeg } from "../server/slack-voice";
import { DecoderPool, UnreadableVoice } from "../server/telegram-voice";
import { FAKE_DEVELOPER, dmEvent, fakeSlack, type FakeSlack } from "./support/fake-slack";
import { fakeEngine } from "./support/fake-dictation";
import { webmOpus } from "./support/webm";
import { tempDir } from "./support/store-temp-dir";
import { until } from "./support/until";

const FAKE_FFMPEG = fileURLToPath(new URL("./fixtures/fake-ffmpeg.mjs", import.meta.url));
const mp4 = (n = 4096) => { const b = Buffer.alloc(n); b.writeUInt32BE(24, 0); b.write("ftypM4A ", 4, "latin1"); return b; };
const clipFile = (id: string, url: string, size: number, mimetype = "audio/webm") => ({ id, url_private_download: url, size, mimetype, subtype: "slack_audio", filetype: "webm" });
/** ffmpeg = the fake, with its own env for this run (never the host's ffmpeg). */
const fakeFfmpeg = (env: Record<string, string>, timeoutMs?: number): Ffmpeg & { spawns: string[][] } => {
  const spawns: string[][] = [];
  const runner = ffmpegRunner({ bin: FAKE_FFMPEG, timeoutMs, spawn: ((cmd: string, args: readonly string[], o: object) => { spawns.push([cmd, ...args]); return nodeSpawn(cmd, args, { ...o, env: { ...process.env, ...env } }); }) as never });
  return Object.assign(runner, { spawns });
};
async function* bytesOf(b: Uint8Array, size = 4096) { for (let i = 0; i < b.length; i += size) yield b.subarray(i, i + size); }

async function connected(t: { after(fn: () => unknown): void }, fake: FakeSlack, messages: SlackMessage[]) {
  const dir = await tempDir(t as never, "slack-voice-");
  const secrets = join(dir, "secrets"); await mkdir(join(secrets, "acme"), { recursive: true });
  await writeFile(join(secrets, "acme", "A"), fake.appToken); await writeFile(join(secrets, "acme", "B"), fake.botToken);
  const channel = new SlackChannel({ directory: join(dir, "slack"), secretsDirectory: secrets, base: fake.base, onMessage: async m => { messages.push(m); }, socket: { backoff: { min: 20, max: 200 }, helloMs: 2_000 } });
  t.after(() => channel.stop());
  await channel.connect({ app_token_file: join(secrets, "acme", "A"), bot_token_file: join(secrets, "acme", "B"), user: FAKE_DEVELOPER });
  channel.start();
  await until(async () => (await channel.status()).transport.state === "connected", "connected");
  return { dir, channel };
}

// slack-answers-one-user, for clips: a stranger's file is never downloaded, decoded or handed on.
test("slack voice: only the configured member's clip is fetched; a stranger's is dropped before any download", async t => {
  const fake = await fakeSlack(); t.after(() => fake.close());
  const messages: SlackMessage[] = [];
  const { channel } = await connected(t, fake, messages);
  const stranger = fake.file("Fstranger", webmOpus(2));
  fake.push("events_api", dmEvent("", { user: "U0STRANGER9", subtype: "file_share", files: [clipFile("Fstranger", stranger, 1000)] }));
  const mine = fake.file("Fmine", webmOpus(2));
  fake.push("events_api", dmEvent("", { subtype: "file_share", files: [clipFile("Fmine", mine, 1000)] }));
  await until(() => messages.length === 1, "the developer's clip");
  assert.equal((await channel.status()).dropped, 1);
  assert.deepEqual(messages[0].clip, { id: "Fmine", url: mine, size: 1000, mimetype: "audio/webm" });
  let got = 0; for await (const piece of channel.download(messages[0].clip!, 1_000_000)) got += piece.length;
  assert.equal(got, webmOpus(2).length);
  assert.deepEqual(fake.calls.filter(c => c.method.startsWith("file:")).map(c => c.method), ["file:Fmine"], "the stranger's file is never asked for");
  assert.equal(fake.calls.find(c => c.method === "file:Fmine")?.token, fake.botToken);
});

test("slack voice: the size cap holds by the declared size (no request) and while streaming; a link off Slack's host is refused", async t => {
  const fake = await fakeSlack(); t.after(() => fake.close());
  const { channel } = await connected(t, fake, []);
  const url = fake.file("Fbig", Buffer.alloc(300_000), { lie: true });
  const drain = async (it: AsyncIterable<Uint8Array>) => { for await (const _ of it) { /* read */ } };
  await assert.rejects(drain(channel.download({ id: "Fbig", url, size: 300_000, mimetype: "audio/webm" }, 100_000)), UnreadableVoice);
  assert.ok(!fake.calls.some(c => c.method === "file:Fbig"), "declared too large: never requested");
  // Declared small, served large (no content-length): stopped once past the cap while streaming.
  await assert.rejects(drain(channel.download({ id: "Fbig", url, size: 10, mimetype: "audio/webm" }, 100_000)), /larger than/);
  await assert.rejects(drain(channel.download({ id: "Fx", url: "https://elsewhere.example/clip.webm", size: 10, mimetype: "audio/webm" }, 100_000)), /isn't Slack's/);
  // An app made before voice (no files:read): Slack answers with a sign-in page; the developer is told what to add.
  const noScope = fake.file("Fscope", webmOpus(1), { scope: false });
  await assert.rejects(drain(channel.download({ id: "Fscope", url: noScope, size: 10, mimetype: "audio/webm" }, 100_000)), MissingFilesScope);
});

test("slack voice: an MP4/AAC clip goes through ffmpeg as an argument array (no shell), and the check runs once", async t => {
  const dir = await tempDir(t as never, "slack-ff-");
  const log = join(dir, "ffmpeg.log");
  const odd = join(dir, "a b;$(touch pwned)"); await mkdir(odd);
  const ffmpeg = fakeFfmpeg({ FAKE_FFMPEG_LOG: log, FAKE_FFMPEG_SECONDS: "4" });
  const pool = new DecoderPool(); t.after(() => pool.close());
  const engine = fakeEngine();
  const r = await transcribeClip(bytesOf(mp4()), { pool, engine, ffmpeg, directory: odd, sleep: async () => {} });
  assert.equal(r.seconds, 4);
  await transcribeClip(bytesOf(mp4()), { pool, engine, ffmpeg, directory: odd, sleep: async () => {} });
  const runs = (await readFile(log, "utf8")).trim().split("\n").map(l => JSON.parse(l) as { args: string[] });
  assert.equal(runs.filter(x => x.args[0] === "-version").length, 1, "ffmpeg is checked once and the answer kept");
  const decode = runs.find(x => x.args.includes("-i"))!;
  const input = decode.args[decode.args.indexOf("-i") + 1];
  assert.ok(input.startsWith(odd), "the path arrives as one argument, quotes and $() untouched");
  assert.deepEqual(decode.args.slice(-8), ["-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1"]);
  assert.ok(!(await readdir(dir)).includes("pwned"), "nothing ran through a shell");
  assert.deepEqual(await readdir(odd), [], "the clip's temp copy is removed");
});

test("slack voice: an ffmpeg run past its timeout is killed, and the clip is unreadable", async t => {
  const dir = await tempDir(t as never, "slack-ff-");
  const log = join(dir, "ffmpeg.log");
  const ffmpeg = fakeFfmpeg({ FAKE_FFMPEG_LOG: log, FAKE_FFMPEG_HANG: "1" }, 300);
  const pool = new DecoderPool(); t.after(() => pool.close());
  await assert.rejects(transcribeClip(bytesOf(mp4()), { pool, engine: fakeEngine(), ffmpeg, directory: dir, sleep: async () => {} }), /took longer than/);
  const pid = (await readFile(log, "utf8")).trim().split("\n").map(l => JSON.parse(l) as { args: string[]; pid: number }).find(x => x.args.includes("-i"))!.pid;
  await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, "the hung ffmpeg gone");
});

test("slack voice: no ffmpeg means NeedsFfmpeg for AAC, while WebM/Opus still transcribes in process", async t => {
  const dir = await tempDir(t as never, "slack-ff-");
  const missing = ffmpegRunner({ bin: join(dir, "no-such-ffmpeg") });
  const pool = new DecoderPool(); t.after(() => pool.close());
  await assert.rejects(transcribeClip(bytesOf(mp4()), { pool, engine: fakeEngine(), ffmpeg: missing, directory: dir }), NeedsFfmpeg);
  const r = await transcribeClip(bytesOf(webmOpus(20)), { pool, engine: fakeEngine(), ffmpeg: missing, directory: dir, sleep: async () => {} });
  assert.equal(r.seconds, 20);
  await assert.rejects(transcribeClip(bytesOf(Buffer.from("not audio at all")), { pool, engine: fakeEngine(), ffmpeg: missing, directory: dir }), UnreadableVoice);
  await assert.rejects(transcribeClip(bytesOf(webmOpus(30)), { pool, engine: fakeEngine(), ffmpeg: missing, directory: dir, maxBytes: 2000 }), /larger than/);
});

test("slack voice: a clip becomes a voice item in its batch; one that can't be read gets one line in its thread", async t => {
  const fake = await fakeSlack(); t.after(() => fake.close());
  const dir = await tempDir(t as never, "slack-in-");
  const api = slackApi({ token: fake.botToken, base: fake.base });
  const delivered: string[] = [];
  let fail: Error | null = null;
  const inbound = new SlackInbound({
    directory: join(dir, "slack"), app: async () => "appkey1", withApi: fn => fn(api), quietMs: 100, firstMs: 10,
    deliver: async (_t, text) => { delivered.push(text); },
    transcribe: async () => { if (fail) throw fail; return { text: "ship the acme fix today", seconds: 7, parts: 1 }; },
  });
  t.after(() => inbound.stop());
  const msg = (ts: string): SlackMessage => ({ channel: "slack", key: `ev:${ts}`, dm: "D0ACMEDM01", ts, threadTs: null, user: FAKE_DEVELOPER, text: "", at: Date.now(), files: true, clip: clipOf([clipFile("F1", "http://127.0.0.1:1/api/files/F1", 10)]) });
  await inbound.message(msg("1700000100.000100"));
  await until(() => delivered.length === 1, "the clip's batch");
  assert.match(delivered[0], /a voice note/);
  assert.match(delivered[0], /ship the acme fix today/);
  for (const [error, line] of [[new NeedsFfmpeg(), slackText.clipNeedsFfmpeg], [new MissingFilesScope(), slackText.clipNeedsScope], [new UnreadableVoice("no audio in it"), slackText.clipUnreadable("no audio in it")]] as const) {
    fail = error;
    const before = fake.posts().length;
    await inbound.message(msg(`17000002${before}0.000100`));
    await until(() => fake.posts().length === before + 1, `the line for ${error.name}`);
    assert.equal(fake.posts().at(-1)!.body.text, line);
  }
  assert.equal(delivered.length, 1, "an unreadable clip delivers nothing");
});
