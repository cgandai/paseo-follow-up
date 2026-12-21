#!/usr/bin/env node
// A stand-in for ffmpeg in tests (tests/slack-voice.test.ts): records its argv (one JSON line per run) to
// FAKE_FFMPEG_LOG, answers -version, and writes FAKE_FFMPEG_SECONDS of 16 kHz mono PCM16 to stdout, or hangs with
// FAKE_FFMPEG_HANG (the timeout must kill it), or fails with FAKE_FFMPEG_FAIL. It never reads the file's audio.
import { appendFileSync, existsSync } from "node:fs";
const args = process.argv.slice(2);
if (process.env.FAKE_FFMPEG_LOG) appendFileSync(process.env.FAKE_FFMPEG_LOG, JSON.stringify({ args, pid: process.pid }) + "\n");
if (args[0] === "-version") { process.stdout.write("ffmpeg version fake\n"); process.exit(0); }
const input = args[args.indexOf("-i") + 1];
if (!input || !existsSync(input)) { process.stderr.write(`${input}: No such file or directory\n`); process.exit(1); }
if (process.env.FAKE_FFMPEG_FAIL) { process.stderr.write("Invalid data found when processing input\n"); process.exit(1); }
if (process.env.FAKE_FFMPEG_HANG) setInterval(() => {}, 1000);
else {
  const samples = Math.round(Number(process.env.FAKE_FFMPEG_SECONDS ?? "3") * 16000);
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) pcm.writeInt16LE(Math.round(Math.sin(i / 8) * 8000), i * 2); // a tone, not silence
  process.stdout.write(pcm, () => process.exit(0));
}
