/**
 * Slack voice clips to text (docs/channels.md#slack-voice), through the same dictation engine as Telegram's voice notes.
 * A clip's container is read from its first bytes, never from what Slack says it is:
 *
 * - **WebM/Opus** (a browser's recorder): Follow-up's own demuxer (`server/webm-demux.ts`) and the `opus-decoder` it
 *   already ships, streamed exactly as a Telegram note is (`transcribeVoice`).
 * - **MP4/AAC** (Slack's phone apps, and the copy Slack serves of a clip): ffmpeg from the host's PATH, if there is one.
 *   No AAC decoder ships with Follow-up (every one on npm is GPL or LGPL). ffmpeg is checked once, on first need, and
 *   the answer is kept; it runs with an argument array (never a shell) on a capped temp file, and a run past
 *   `FFMPEG_TIMEOUT_MS` is killed. Without it the developer gets one line in the thread (`NeedsFfmpeg`).
 * - **Ogg/Opus**: as a Telegram note.
 *
 * Only the line's one member's clips get here: the one-user rule runs before anything is downloaded (invariant 1110.2).
 */
import { spawn as nodeSpawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Writable } from "node:stream";
import { ChunkCutter, floatToPcm16, pcm16ToFloat, SAMPLE_RATE } from "./dictation-audio";
import { engineText, transcribeVoice, UnreadableVoice, type DecoderPool, type Transcriber, type VoiceResult } from "./telegram-voice";
import { looksLikeWebm } from "./webm-demux";
/** The one "couldn't read this clip" error, shared with Telegram's voice notes; the Slack side takes it from here. */
export { UnreadableVoice };

/** The largest clip the line downloads: checked against the size Slack declares, and again while it streams. */
export const CLIP_MAX_BYTES = 20 * 1024 * 1024;
/** How long one ffmpeg run may take before it's killed (a 20 MB clip decodes in seconds). */
export const FFMPEG_TIMEOUT_MS = 120_000;
const FFMPEG_CHECK_MS = 5_000;
const STDERR_KEPT = 2_000;

/** An AAC clip and no ffmpeg on the host: the developer is told so in the thread. */
export class NeedsFfmpeg extends Error {
  constructor() { super("AAC clips need ffmpeg on the host"); this.name = "NeedsFfmpeg"; }
}

type Spawn = (command: string, args: readonly string[], options: { stdio: ("ignore" | "pipe")[] }) => ChildProcess;
export type Ffmpeg = {
  /** Whether ffmpeg runs here: asked once, on first call, then kept. */
  available(): Promise<boolean>;
  /** The file's audio as 16 kHz mono PCM16 (little-endian), as ffmpeg writes it. */
  decode(file: string): AsyncIterable<Uint8Array>;
};

export function ffmpegRunner({ bin = "ffmpeg", timeoutMs = FFMPEG_TIMEOUT_MS, spawn = nodeSpawn as unknown as Spawn }: { bin?: string; timeoutMs?: number; spawn?: Spawn } = {}): Ffmpeg {
  let checked: Promise<boolean> | null = null;
  return {
    available: () => checked ??= new Promise<boolean>(resolve => {
      let p: ChildProcess;
      try { p = spawn(bin, ["-version"], { stdio: ["ignore", "ignore", "ignore"] }); } catch { resolve(false); return; }
      const timer = setTimeout(() => { p.kill("SIGKILL"); resolve(false); }, FFMPEG_CHECK_MS);
      p.on("error", () => { clearTimeout(timer); resolve(false); });
      p.on("exit", code => { clearTimeout(timer); resolve(code === 0); });
    }),
    async *decode(file) {
      const p = spawn(bin, ["-nostdin", "-hide_banner", "-loglevel", "error", "-i", file, "-vn", "-ac", "1", "-ar", String(SAMPLE_RATE), "-f", "s16le", "pipe:1"], { stdio: ["ignore", "pipe", "pipe"] });
      let stderr = "", timedOut = false, failed: Error | null = null;
      p.stderr?.on("data", (d: Buffer) => { if (stderr.length < STDERR_KEPT) stderr += d.toString("utf8"); });
      const exited = new Promise<number | null>(resolve => { p.on("exit", code => resolve(code)); p.on("error", error => { failed = error; resolve(null); }); });
      const timer = setTimeout(() => { timedOut = true; p.kill("SIGKILL"); }, timeoutMs);
      try {
        if (p.stdout) for await (const chunk of p.stdout) yield new Uint8Array(chunk as Buffer);
        const code = await exited;
        if (timedOut) throw new UnreadableVoice(`ffmpeg took longer than ${Math.round(timeoutMs / 1000)} s`);
        if (failed) throw new UnreadableVoice(`ffmpeg didn't start: ${(failed as Error).message.slice(0, 120)}`);
        if (code !== 0) throw new UnreadableVoice(`ffmpeg couldn't read it${stderr.trim() ? `: ${stderr.trim().split("\n").pop()!.slice(0, 160)}` : ""}`);
      } finally {
        clearTimeout(timer);
        if (p.exitCode === null && p.signalCode === null) p.kill("SIGKILL");
      }
    },
  };
}

/** How long cancelling one recording may take once a clip is past its deadline. */
const CANCEL_MS = 5_000;

/**
 * The engine bound to a clip's deadline. Once `signal` aborts, every call still waiting and every later one rejects at
 * once, so the clip lets go of the decoder pool (one clip at a time) instead of holding it for the next clips. Each
 * recording it started is cancelled, and each cancel is bounded too.
 */
export function abortableEngine(engine: Transcriber, signal: AbortSignal, cancelMs = CANCEL_MS): Transcriber {
  const started = new Set<string>();
  const stopped = () => new Error("The clip ran past its deadline.");
  const gone = new Promise<never>((_, reject) => { if (signal.aborted) reject(stopped()); else signal.addEventListener("abort", () => reject(stopped()), { once: true }); });
  gone.catch(() => undefined);
  const bounded = (p: Promise<unknown>): Promise<void> => Promise.race([p.then(() => undefined, () => undefined), new Promise<void>(resolve => { const t = setTimeout(resolve, cancelMs); t.unref?.(); })]);
  signal.addEventListener("abort", () => { for (const id of started) void bounded(engine.cancel(id)); }, { once: true });
  const guard = <T>(call: () => Promise<T>): Promise<T> => signal.aborted ? Promise.reject(stopped()) : Promise.race([call(), gone]);
  return {
    start: (id = randomUUID()) => guard(() => {
      // The id is known before the engine answers: a start that never answers is still cancelled at the deadline.
      started.add(id);
      const p = engine.start(id);
      // An engine that names its own recording, or one that starts after the deadline: cancelled as soon as it's known.
      p.then(got => { if (got !== id) started.add(got); if (signal.aborted) void bounded(engine.cancel(got)); }, () => undefined);
      return p;
    }),
    chunk: (id, seq, pcm) => guard(() => engine.chunk(id, seq, pcm)),
    finish: (id, total) => guard(() => engine.finish(id, total)),
    result: id => guard(() => engine.result(id)),
    cancel: id => bounded(engine.cancel(id)),
  };
}

/** Transcribe 16 kHz mono PCM16 as it streams: cut at pauses into the engine's parts, as a voice note is. */
export async function transcribePcm(pcm: AsyncIterable<Uint8Array>, deps: { engine: Transcriber; sleep?: (ms: number) => Promise<void> }): Promise<VoiceResult> {
  const sleep = deps.sleep ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const id = await deps.engine.start();
  const cutter = new ChunkCutter();
  let seq = 0, samples = 0, odd: Uint8Array | null = null;
  const send = async (part: Float32Array) => { const out = floatToPcm16(part); await deps.engine.chunk(id, seq++, new Uint8Array(out.buffer, out.byteOffset, out.byteLength)); };
  try {
    for await (let piece of pcm) {
      if (odd) { const joined = new Uint8Array(odd.length + piece.length); joined.set(odd); joined.set(piece, odd.length); piece = joined; odd = null; }
      const whole = piece.length & ~1;
      if (whole < piece.length) odd = piece.slice(whole);
      if (!whole) continue;
      const aligned = new Uint8Array(piece.subarray(0, whole)); // its own buffer, so the Int16 view lines up
      const floats = pcm16ToFloat(new Int16Array(aligned.buffer, 0, whole / 2));
      samples += floats.length;
      for (const part of cutter.push(floats)) await send(part);
    }
    const rest = cutter.flush();
    if (rest) await send(rest);
    if (!samples) throw new UnreadableVoice("no audio in it");
    await deps.engine.finish(id, seq);
  } catch (error) {
    await deps.engine.cancel(id);
    throw error;
  }
  return engineText(deps.engine, id, samples, seq, sleep);
}

export type ClipDeps = { pool: DecoderPool; engine: Transcriber; ffmpeg: Ffmpeg; directory: string; maxBytes?: number; sleep?: (ms: number) => Promise<void> };

/** One clip's bytes (as they download) to text, by what its first bytes say it is. */
export async function transcribeClip(bytes: AsyncIterable<Uint8Array>, deps: ClipDeps): Promise<VoiceResult> {
  const it = bytes[Symbol.asyncIterator]();
  // However it ends (no ffmpeg, a format it can't read, a bad file), the download is closed now, not at its deadline.
  try { return await readClip(it, deps); } finally { await it.return?.()?.catch(() => undefined); }
}

async function readClip(it: AsyncIterator<Uint8Array>, deps: ClipDeps): Promise<VoiceResult> {
  const max = deps.maxBytes ?? CLIP_MAX_BYTES;
  const first: Uint8Array[] = [];
  let have = 0, done = false;
  while (have < 12) {
    const next = await it.next();
    if (next.done) { done = true; break; }
    first.push(next.value); have += next.value.length;
  }
  const head = concat(first);
  const all = (async function* () {
    yield head;
    if (done) return;
    for (;;) { const next = await it.next(); if (next.done) return; yield next.value; }
  })();
  if (!head.length) throw new UnreadableVoice("the file was empty");
  if (looksLikeWebm(head)) return transcribeVoice(all, { pool: deps.pool, engine: deps.engine, sleep: deps.sleep, format: "webm", maxBytes: max });
  if (head[0] === 0x4f && head[1] === 0x67 && head[2] === 0x67 && head[3] === 0x53) return transcribeVoice(all, { pool: deps.pool, engine: deps.engine, sleep: deps.sleep, format: "ogg", maxBytes: max });
  if (head.length >= 8 && String.fromCharCode(head[4], head[5], head[6], head[7]) === "ftyp") {
    if (!await deps.ffmpeg.available()) throw new NeedsFfmpeg();
    // MP4 keeps its index anywhere in the file, so ffmpeg reads a whole (capped) copy rather than a pipe.
    const dir = await mkdtemp(join(deps.directory, "clip-"));
    try {
      const file = join(dir, "clip.mp4");
      await writeCapped(all, file, max);
      return await transcribePcm(deps.ffmpeg.decode(file), { engine: deps.engine, sleep: deps.sleep });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  throw new UnreadableVoice("not an audio clip Follow-up can read (WebM, MP4 or Ogg)");
}

/** The clip to a capped file. A failing write (disk full, a size limit) rejects: it never waits for a drain that won't come. */
export async function writeCapped(bytes: AsyncIterable<Uint8Array>, file: string, max: number, open: (file: string) => Writable = f => createWriteStream(f, { mode: 0o600 })): Promise<void> {
  const out = open(file);
  let failed: Error | null = null;
  const closed = new Promise<void>((resolve, reject) => { out.on("close", resolve); out.on("error", error => { failed ??= error; reject(error); }); });
  closed.catch(() => undefined); // observed here, awaited below: a write error is never an unhandled rejection
  let total = 0;
  try {
    for await (const piece of bytes) {
      if (failed) throw failed;
      total += piece.length;
      if (total > max) throw new UnreadableVoice(`larger than ${Math.round(max / 1024 / 1024)} MB`);
      if (!out.write(piece)) await Promise.race([once(out, "drain"), closed]);
    }
    if (failed) throw failed;
  } finally {
    out.end();
    await closed;
  }
}

function concat(parts: Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
