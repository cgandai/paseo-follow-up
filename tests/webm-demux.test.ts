// WebM/Opus clips into Opus packets (server/webm-demux.ts, docs/channels.md#slack-voice): any chunking, unknown-size
// containers, laced blocks, skipped elements, and the refusals. Clips are built in tests/support/webm.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { WebmError, WebmOpusDemuxer, looksLikeWebm } from "../server/webm-demux";
import { DecoderPool, transcribeVoice, UnreadableVoice } from "../server/telegram-voice";
import { fakeEngine } from "./support/fake-dictation";
import { oggOpus } from "./support/ogg";
import { webmOpus } from "./support/webm";

const packets = (bytes: Uint8Array, size: number) => {
  const d = new WebmOpusDemuxer(); const out: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += size) out.push(...d.push(bytes.subarray(i, i + size)));
  d.end();
  return { out, head: d.head };
};

test("webm: every 20 ms frame comes out once, whatever the chunk size, with the OpusHead's channels and pre-skip", () => {
  const clip = webmOpus(12, { junk: 5000 });
  assert.ok(looksLikeWebm(clip));
  for (const size of [1, 7, 4096, clip.length]) {
    const { out, head } = packets(clip, size);
    assert.equal(out.length, 600, `chunks of ${size}`);
    assert.ok(out.every(p => p.length === 1 && p[0] === 0xf8));
    assert.deepEqual(head, { channels: 1, preSkip: 312, inputRate: 48_000, mappingFamily: 0 });
  }
});

test("webm: Xiph, fixed and EBML laced blocks split into their frames", () => {
  for (const lacing of ["xiph", "fixed", "ebml"] as const) assert.equal(packets(webmOpus(3, { lacing, packet: Uint8Array.of(0xf8, 1, 2) }), 333).out.length, 150, lacing);
});

test("webm: refuses what isn't a WebM/Opus clip, in plain words", () => {
  assert.throws(() => packets(oggOpus(1), 100), (e: Error) => e instanceof WebmError && /not a WebM/.test(e.message));
  assert.throws(() => packets(webmOpus(1, { codec: "A_VORBIS" }), 100), (e: Error) => e instanceof WebmError && /Opus/.test(e.message));
  const clip = webmOpus(1);
  assert.throws(() => packets(clip.subarray(0, clip.length - 2), 100), WebmError);
  assert.equal(packets(webmOpus(1, { head: false }), 50).head?.preSkip, 0, "no CodecPrivate: the track's channels, no pre-skip");
});

test("webm: a clip transcribes through the same engine path as a Telegram voice note", async t => {
  const pool = new DecoderPool(); t.after(() => pool.close());
  const engine = fakeEngine();
  async function* pieces(b: Uint8Array) { for (let i = 0; i < b.length; i += 4096) yield b.subarray(i, i + 4096); }
  const result = await transcribeVoice(pieces(webmOpus(30)), { pool, engine, sleep: async () => {}, format: "webm" });
  assert.equal(result.seconds, 30);
  await assert.rejects(transcribeVoice(pieces(oggOpus(2)), { pool, engine, sleep: async () => {}, format: "webm" }), UnreadableVoice);
});

// CR #1114: only the followed Opus track's CodecPrivate is read; another codec's (Vorbis) never breaks the clip.
test("webm: a Vorbis track before or after the Opus one is skipped, CodecPrivate and all", () => {
  for (const vorbis of ["before", "after"] as const) {
    const { out, head } = packets(webmOpus(2, { vorbis }), 77);
    assert.equal(out.length, 100, vorbis);
    assert.equal(head?.preSkip, 312, `${vorbis}: the Opus track's own OpusHead`);
  }
});
