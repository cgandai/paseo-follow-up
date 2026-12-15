// Copied from the paseo-dictation plugin (shared/audio.ts, socket version 2), so Follow-up's boxes record exactly what
// its engine expects: 16 kHz mono PCM16, cut at a pause after 6 s or at 10 s (invariant 482). Keep in step with that
// file; the engine-only helpers (WAV, silence) stay there. No Paseo, DOM or node: imports.

export const SAMPLE_RATE = 16_000;
/** A chunk is cut at the first pause after this many seconds... */
export const CHUNK_MIN_SECONDS = 6;
/** ...and at this many seconds when nobody pauses. */
export const CHUNK_MAX_SECONDS = 10;
const PAUSE_WINDOW_SECONDS = 0.1;
const PAUSE_RMS = 0.012;

/** Linear-interpolation resample of mono float audio to 16 kHz. 16 kHz input is returned as is. */
export function resampleTo16k(input: Float32Array, rate: number): Float32Array {
  if (rate === SAMPLE_RATE) return input;
  const ratio = rate / SAMPLE_RATE;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const at = i * ratio;
    const left = Math.floor(at);
    const right = Math.min(left + 1, input.length - 1);
    const frac = at - left;
    out[i] = input[left] * (1 - frac) + input[right] * frac;
  }
  return out;
}

export function floatToPcm16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    out[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
  }
  return out;
}

function rms(samples: Float32Array, from: number, to: number): number {
  let sum = 0;
  for (let i = from; i < to; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / Math.max(1, to - from));
}

/**
 * Cuts 16 kHz audio into chunks for transcription while recording: at the first pause after
 * CHUNK_MIN_SECONDS, or at CHUNK_MAX_SECONDS. Cutting at a pause keeps words whole, so each chunk
 * transcribes on its own and stop-to-text is only the last chunk.
 */
export class ChunkCutter {
  private buffer = new Float32Array(0);

  *push(samples: Float32Array): Generator<Float32Array> {
    const next = new Float32Array(this.buffer.length + samples.length);
    next.set(this.buffer);
    next.set(samples, this.buffer.length);
    this.buffer = next;
    for (;;) {
      const cut = this.findCut();
      if (cut === null) return;
      yield this.buffer.slice(0, cut);
      this.buffer = this.buffer.slice(cut);
    }
  }

  /** What's left after stop, or null when nothing is. */
  flush(): Float32Array | null {
    const rest = this.buffer;
    this.buffer = new Float32Array(0);
    return rest.length ? rest : null;
  }

  private findCut(): number | null {
    const min = CHUNK_MIN_SECONDS * SAMPLE_RATE;
    const max = CHUNK_MAX_SECONDS * SAMPLE_RATE;
    const window = Math.round(PAUSE_WINDOW_SECONDS * SAMPLE_RATE);
    const end = Math.min(this.buffer.length, max);
    for (let at = min; at + window <= end; at += window) {
      if (rms(this.buffer, at, at + window) < PAUSE_RMS) return at + Math.floor(window / 2);
    }
    return this.buffer.length >= max ? max : null;
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
