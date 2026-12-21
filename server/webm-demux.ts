/**
 * A streaming WebM (Matroska) demuxer for Opus voice clips (Slack's recorder, browsers' MediaRecorder), so a clip goes
 * through the same `opus-decoder` and transcription path as a Telegram voice note with no new dependency
 * (docs/channels.md#slack-voice). Bytes go in as they download; whole Opus packets come out.
 *
 * EBML is read flat: a container element (Segment, Cluster, Tracks, ...) contributes only its header, so containers of
 * unknown size (what MediaRecorder writes while it records) need no special case. Elements Follow-up has no use for
 * (cues, tags, seek heads, voids) are skipped by size without being held. It follows the first Opus audio track and
 * reads its OpusHead (CodecPrivate) for the channel count and pre-skip. Laced blocks (Xiph, fixed, EBML) are split.
 */
import type { OpusHead } from "./ogg-demux";

/** Bytes that aren't a readable WebM/Opus stream. */
export class WebmError extends Error {
  constructor(message: string) { super(message); this.name = "WebmError"; }
}

const EBML = 0x1a45dfa3, SEGMENT = 0x18538067, TRACKS = 0x1654ae6b, TRACK_ENTRY = 0xae, AUDIO = 0xe1, CLUSTER = 0x1f43b675, BLOCK_GROUP = 0xa0;
const TRACK_NUMBER = 0xd7, TRACK_TYPE = 0x83, CODEC_ID = 0x86, CODEC_PRIVATE = 0x63a2, CHANNELS = 0x9f, SIMPLE_BLOCK = 0xa3, BLOCK = 0xa1;
/** Containers read through (header only). */
const CONTAINERS = new Set([SEGMENT, TRACKS, TRACK_ENTRY, AUDIO, CLUSTER, BLOCK_GROUP]);
/** Leaves read whole; every other element is skipped by its size. */
const LEAVES = new Set([TRACK_NUMBER, TRACK_TYPE, CODEC_ID, CODEC_PRIVATE, CHANNELS, SIMPLE_BLOCK, BLOCK]);
/** A block or header larger than this isn't a voice clip's (an Opus packet is a few KB). */
const MAX_LEAF = 1024 * 1024;

/** `priv` is the track's CodecPrivate as it came: read as an OpusHead only once this is the Opus track followed. */
type Track = { number: number | null; type: number | null; codec: string | null; priv: Uint8Array | null; channels: number | null };

export class WebmOpusDemuxer {
  private buffer: Uint8Array = new Uint8Array(0);
  private skip = 0;
  private started = false;
  private track: Track | null = null;
  private audio: number | null = null;
  head: OpusHead | null = null;

  /** Feed bytes; get the audio packets they complete. */
  *push(bytes: Uint8Array): Generator<Uint8Array> {
    if (this.skip) {
      const n = Math.min(this.skip, bytes.length);
      this.skip -= n; bytes = bytes.subarray(n);
    }
    this.buffer = this.buffer.length ? concat(this.buffer, bytes) : bytes;
    for (;;) {
      const b = this.buffer;
      const id = readId(b, 0);
      if (!id) return;
      const size = readSize(b, id.length);
      if (!size) return;
      const at = id.length + size.length;
      if (!this.started) {
        if (id.value !== EBML) throw new WebmError("not a WebM file");
        this.started = true;
      }
      if (CONTAINERS.has(id.value)) {
        if (id.value === TRACK_ENTRY) this.endTrack(), this.track = { number: null, type: null, codec: null, priv: null, channels: null };
        if (id.value === CLUSTER) this.endTrack();
        this.buffer = b.subarray(at);
        continue;
      }
      if (!LEAVES.has(id.value) || size.value === null) {
        if (size.value === null) throw new WebmError("an element of unknown size");
        const have = b.length - at;
        if (have >= size.value) { this.buffer = b.subarray(at + size.value); continue; }
        this.skip = size.value - have; this.buffer = new Uint8Array(0);
        return;
      }
      if (size.value > MAX_LEAF) throw new WebmError("an element too large for a voice clip");
      if (b.length < at + size.value) return;
      const body = b.subarray(at, at + size.value);
      this.buffer = b.subarray(at + size.value);
      if (id.value === SIMPLE_BLOCK || id.value === BLOCK) yield* this.block(body);
      else this.leaf(id.value, body);
    }
  }

  /** The end of the file: no half element left, and an Opus track was found. */
  end(): void {
    this.endTrack();
    if (this.skip || this.buffer.length) throw new WebmError("the file ends in the middle of an element");
    if (!this.head) throw new WebmError("no Opus track");
  }

  private leaf(id: number, body: Uint8Array): void {
    const t = this.track;
    if (!t) return;
    if (id === TRACK_NUMBER) t.number = uint(body);
    else if (id === TRACK_TYPE) t.type = uint(body);
    else if (id === CODEC_ID) t.codec = new TextDecoder().decode(body).replace(/\0+$/, "");
    else if (id === CHANNELS) t.channels = uint(body);
    else if (id === CODEC_PRIVATE) t.priv = body.slice(); // another codec's (Vorbis) is never parsed
  }

  /** A track entry is complete when the next one or the first cluster starts. */
  private endTrack(): void {
    const t = this.track;
    this.track = null;
    if (!t || this.audio !== null || t.codec !== "A_OPUS" || (t.type !== null && t.type !== 2) || t.number === null) return;
    this.audio = t.number;
    this.head = t.priv ? opusHead(t.priv) : { channels: t.channels ?? 1, preSkip: 0, inputRate: 48_000, mappingFamily: 0 };
  }

  private *block(body: Uint8Array): Generator<Uint8Array> {
    if (this.audio === null) {
      if (this.head === null && this.started) throw new WebmError("audio before an Opus track (not Opus?)");
      return;
    }
    const track = readSize(body, 0);
    if (!track || track.value !== this.audio) return;
    let at = track.length + 3; // timecode (2) and flags (1)
    if (at > body.length) throw new WebmError("a block cut short");
    const lacing = (body[at - 1] >> 1) & 3;
    if (!lacing) { yield body.subarray(at); return; }
    const frames = body[at++] + 1;
    const sizes: number[] = [];
    if (lacing === 1) { // Xiph
      for (let i = 0; i < frames - 1; i++) { let n = 0, v; do { v = body[at++]; n += v; } while (v === 255 && at < body.length); sizes.push(n); }
    } else if (lacing === 3 && frames > 1) { // EBML
      const first = readSize(body, at);
      if (!first || first.value === null) throw new WebmError("a bad lace");
      at += first.length; sizes.push(first.value);
      for (let i = 1; i < frames - 1; i++) {
        const d = readSize(body, at);
        if (!d || d.value === null) throw new WebmError("a bad lace");
        at += d.length;
        sizes.push(sizes[i - 1] + d.value - (2 ** (7 * d.length - 1) - 1));
      }
    }
    const rest = body.length - at - sizes.reduce((a, n) => a + n, 0);
    if (lacing === 2) { const each = (body.length - at) / frames; if (!Number.isInteger(each)) throw new WebmError("a bad lace"); for (let i = 0; i < frames; i++) sizes.push(each); }
    else if (rest < 0) throw new WebmError("a bad lace");
    if (lacing !== 2) sizes.push(rest);
    for (const n of sizes) { if (at + n > body.length || n < 0) throw new WebmError("a bad lace"); yield body.subarray(at, at + n); at += n; }
  }
}

/** True when the bytes start like a WebM (EBML) file; at least 4 bytes. */
export const looksLikeWebm = (b: Uint8Array): boolean => b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;

function opusHead(p: Uint8Array): OpusHead {
  if (p.length < 19 || new TextDecoder().decode(p.subarray(0, 8)) !== "OpusHead") throw new WebmError("an Opus track without its OpusHead");
  return { channels: p[9], preSkip: p[10] | (p[11] << 8), inputRate: (p[12] | (p[13] << 8) | (p[14] << 16) | (p[15] << 24)) >>> 0, mappingFamily: p[18] };
}

/** An element id (its marker bits kept), or null when the bytes don't hold it yet. */
function readId(b: Uint8Array, at: number): { value: number; length: number } | null {
  if (at >= b.length) return null;
  const length = b[at] >= 0x80 ? 1 : b[at] >= 0x40 ? 2 : b[at] >= 0x20 ? 3 : b[at] >= 0x10 ? 4 : 0;
  if (!length) throw new WebmError("a bad element id");
  if (at + length > b.length) return null;
  let value = 0;
  for (let i = 0; i < length; i++) value = value * 256 + b[at + i];
  return { value, length };
}

/** A size vint (marker removed; all ones = unknown, null), or null when the bytes don't hold it yet. */
function readSize(b: Uint8Array, at: number): { value: number | null; length: number } | null {
  if (at >= b.length) return null;
  let length = 1;
  while (length <= 8 && !(b[at] & (0x80 >> (length - 1)))) length++;
  if (length > 8) throw new WebmError("a bad element size");
  if (at + length > b.length) return null;
  let value = b[at] & (0xff >> length), ones = value === (0xff >> length);
  for (let i = 1; i < length; i++) { value = value * 256 + b[at + i]; ones &&= b[at + i] === 0xff; }
  return { value: ones ? null : value, length };
}

function uint(b: Uint8Array): number { let v = 0; for (const x of b) v = v * 256 + x; return v; }

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a); out.set(b, a.length);
  return out;
}
