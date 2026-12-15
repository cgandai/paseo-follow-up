// Dictation in Follow-up's boxes through the paseo-dictation plugin's engine (invariant 482,
// dictation-boxes-use-the-local-engine). The app records 16 kHz parts, keeps each one in the browser until the worker
// says the engine has it on disk, and the worker relays them to that plugin's socket (server/dictation-engine.ts). The
// mic, the browser copy and the session follow that plugin's own client (client/web.ts, client/session.ts there), so a
// box behaves as its composer mic does: live text, Done or Esc, Retry and Download when the engine fails, nothing lost.
// Local only: no cloud speech, no network call with audio.
import { Platform } from "react-native";
import { ChunkCutter, base64ToBytes, bytesToBase64, floatToPcm16, resampleTo16k } from "../shared/dictation-audio";
import type { EngineRecording } from "../shared/dictation";
import { textNow } from "./i18n";

// The tsconfig has no DOM lib: the few browser APIs used here are typed at the call.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const g = globalThis as Any;

export type Mic = { stop(): void };
export type OpenMic = (onAudio: (samples: Float32Array, rate: number) => void, onLevel: (level: number) => void) => Promise<Mic>;

/** The web mic: the desktop app and browsers. Phones get none (plugins have no mic there yet), so no mic is drawn. */
export function hasWebMic(): boolean {
  return Platform.OS === "web" && typeof g.navigator?.mediaDevices?.getUserMedia === "function" && Boolean(g.AudioContext || g.webkitAudioContext);
}

/** Plain words for the browser's mic errors. */
export function micErrorText(error: unknown): string {
  const name = (error as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "Paseo isn't allowed to use the microphone. Allow it in your system or browser settings, then try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone was found.";
  if (name === "NotReadableError") return "The microphone is busy in another app.";
  return `The microphone didn't start: ${(error as Error)?.message ?? String(error)}`;
}

export const openWebMic: OpenMic = async (onAudio, onLevel) => {
  let stream: Any;
  try {
    stream = await g.navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (error) { throw new Error(micErrorText(error)); }
  const Context = g.AudioContext || g.webkitAudioContext;
  const context = new Context();
  const source = context.createMediaStreamSource(stream);
  // ScriptProcessor, as Paseo's own dictation and the dictation plugin do: no worklet module to load from a bundle.
  const processor = context.createScriptProcessor(4096, 1, 1);
  const mute = context.createGain();
  mute.gain.value = 0;
  processor.onaudioprocess = (event: Any) => {
    const copy = new Float32Array(event.inputBuffer.getChannelData(0));
    let sum = 0;
    for (let i = 0; i < copy.length; i++) sum += copy[i] * copy[i];
    onLevel(Math.min(1, Math.sqrt(sum / copy.length) * 6));
    onAudio(copy, context.sampleRate);
  };
  source.connect(processor);
  processor.connect(mute);
  mute.connect(context.destination);
  if (context.state === "suspended") await context.resume().catch(() => undefined);
  return {
    stop() {
      processor.onaudioprocess = null;
      try { source.disconnect(); processor.disconnect(); mute.disconnect(); } catch { /* already gone */ }
      for (const track of stream.getTracks()) track.stop();
      void context.close().catch(() => undefined);
    },
  };
};

// The browser copy: every part stays in IndexedDB until the worker says the engine has it on disk.
type Chunk = { id: string; seq: number; pcm: Uint8Array };
const DB = "follow-up-dictation";
const STORE = "chunks";
let opening: Promise<Any> | null = null;
function db(): Promise<Any> | null {
  if (Platform.OS !== "web" || !g.indexedDB) return null;
  opening ??= new Promise((resolve, reject) => {
    const request = g.indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => { opening = null; throw error; });
  return opening;
}
async function store(mode: "readwrite", op: (s: Any) => Any): Promise<void> {
  const opened = db();
  if (!opened) return;
  const database = await opened;
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction(STORE, mode);
    op(tx.objectStore(STORE));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
const keyOf = (c: Pick<Chunk, "id" | "seq">) => `${c.id}/${String(c.seq).padStart(4, "0")}`;
export type Mirror = { put(chunk: Chunk): Promise<void>; drop(chunk: Pick<Chunk, "id" | "seq">): Promise<void> };
const webMirror: Mirror = {
  put: chunk => store("readwrite", s => s.put(chunk, keyOf(chunk))).catch(() => undefined),
  drop: chunk => store("readwrite", s => s.delete(keyOf(chunk))).catch(() => undefined),
};

export function downloadWav(base64: string, name: string): boolean {
  if (Platform.OS !== "web" || !g.document) return false;
  const url = g.URL.createObjectURL(new g.Blob([base64ToBytes(base64)], { type: "audio/wav" }));
  const link = g.document.createElement("a");
  link.href = url;
  link.download = name;
  g.document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => g.URL.revokeObjectURL(url), 10_000);
  return true;
}

/** The worker's `follow.dictation`, one op at a time. */
export type EngineApi = (input:
  | { op: "start" | "cancel" | "retry" | "inserted" | "get" | "wav"; id: string }
  | { op: "chunk"; id: string; seq: number; pcm: string }
  | { op: "finish"; id: string; total: number }
  | { op: "warm" }) => Promise<{ recording?: EngineRecording | null; seq?: number; wav?: string; name?: string; problem?: string | null }>;

export type Phase = "idle" | "starting" | "recording" | "transcribing" | "failed" | "error";
export type EngineView = {
  phase: Phase;
  /** The box that started it (`owner` of `start`), so only that box draws the bar. */
  owner: string | null;
  id: string | null;
  /** The words so far: live while recording. */
  text: string;
  seconds: number;
  level: number;
  /** Parts not yet transcribed (uploads plus the engine's queue). */
  pending: number;
  /** True once every part is on the host's disk. */
  saved: boolean;
  /** Plain words for "failed" and "error", or a warning while recording (the model couldn't load). */
  message: string | null;
};
const IDLE: EngineView = { phase: "idle", owner: null, id: null, text: "", seconds: 0, level: 0, pending: 0, saved: true, message: null };

export type EngineDeps = {
  openMic?: OpenMic;
  mirror?: Mirror;
  newId?: () => string;
  /** How often to read the recording back while it's live (the worker never pushes it). */
  pollMs?: number;
  uploadBackoffMs?: (attempt: number) => number;
  /** The text is ready but its box is gone: say where it is. */
  orphaned?: (text: string) => void;
};

export function randomId(): string {
  const bytes = new Uint8Array(12);
  g.crypto.getRandomValues(bytes);
  return "fu" + Array.from(bytes, (b: number) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * One dictation at a time for the whole app (there's one mic): the box that starts it owns it. Never loses audio:
 * every part is in the browser before it's sent and on the host's disk before it's transcribed; leaving a box
 * mid-recording stops (keeps) rather than cancels; nothing here times out.
 */
export class EngineSession {
  private view: EngineView = IDLE;
  private readonly listeners = new Set<() => void>();
  private mic: Mic | null = null;
  private cutter = new ChunkCutter();
  private seq = 0;
  private samples = 0;
  private uploads: Promise<void> = Promise.resolve();
  private uploading = 0;
  private serverPending = 0;
  private finished = false;
  private generation = 0;
  private poll: ReturnType<typeof setInterval> | null = null;
  /** Set by the owning box each render; null once it's gone. */
  api: EngineApi | null = null;
  insert: ((text: string) => void) | null = null;

  constructor(private readonly deps: EngineDeps = {}) {}

  get state(): EngineView { return this.view; }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private set(patch: Partial<EngineView>) {
    this.view = { ...this.view, ...patch, pending: patch.pending ?? this.uploading + this.serverPending, saved: this.uploading === 0 };
    for (const listener of this.listeners) listener();
  }
  get busy(): boolean { return this.view.phase === "starting" || this.view.phase === "recording" || this.view.phase === "transcribing"; }

  private call: EngineApi = input => this.api ? this.api(input) : Promise.reject(new Error("Follow-up isn't connected to its host."));

  async start(owner: string): Promise<void> {
    if (this.busy) return;
    const generation = ++this.generation;
    const id = (this.deps.newId ?? randomId)();
    this.cutter = new ChunkCutter();
    this.seq = 0; this.samples = 0; this.uploading = 0; this.serverPending = 0; this.finished = false;
    this.uploads = Promise.resolve();
    this.set({ ...IDLE, phase: "starting", owner, id });
    void this.call({ op: "warm" }).then(warm => {
      if (warm.problem && generation === this.generation && this.busy) this.set({ message: warm.problem });
    }).catch(() => undefined);
    try {
      await this.call({ op: "start", id });
      const mic = await (this.deps.openMic ?? openWebMic)((samples, rate) => this.onAudio(generation, samples, rate), level => { if (generation === this.generation) this.set({ level }); });
      if (generation !== this.generation) { mic.stop(); return; }
      this.mic = mic;
      this.set({ phase: "recording" });
      this.startPolling(id);
    } catch (error) {
      if (generation !== this.generation) return;
      this.set({ phase: "error", message: error instanceof Error ? error.message : String(error) });
      void this.call({ op: "cancel", id }).catch(() => undefined);
    }
  }

  private onAudio(generation: number, samples: Float32Array, rate: number) {
    if (generation !== this.generation || this.view.phase !== "recording") return;
    const audio = resampleTo16k(samples, rate);
    this.samples += audio.length;
    for (const chunk of this.cutter.push(audio)) this.send(chunk);
    const seconds = Math.floor(this.samples / 16_000);
    if (seconds !== this.view.seconds) this.set({ seconds });
  }

  private send(samples: Float32Array) {
    const id = this.view.id!;
    const seq = this.seq++;
    const pcm16 = floatToPcm16(samples);
    const chunk = { id, seq, pcm: new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength) };
    const mirror = this.deps.mirror ?? webMirror;
    const backoff = this.deps.uploadBackoffMs ?? ((attempt: number) => Math.min(30_000, 500 * 2 ** attempt));
    this.uploading++;
    this.set({});
    // The browser copy first; uploads go one at a time, in order, and retry until the host has the part.
    this.uploads = this.uploads.then(async () => {
      await mirror.put(chunk);
      for (let attempt = 0; ; attempt++) {
        try { await this.call({ op: "chunk", id, seq, pcm: bytesToBase64(chunk.pcm) }); break; }
        catch {
          if (this.view.id !== id || this.view.phase === "idle") return;
          await new Promise(resolve => setTimeout(resolve, backoff(attempt)));
        }
      }
      await mirror.drop(chunk);
      this.uploading--;
      this.set({});
    });
  }

  private startPolling(id: string) {
    this.stopPolling();
    this.poll = setInterval(() => {
      if (this.view.id !== id || !this.busy) { this.stopPolling(); return; }
      void this.call({ op: "get", id }).then(r => { if (r.recording) this.apply(r.recording); }).catch(() => undefined);
    }, this.deps.pollMs ?? 1_000);
  }
  private stopPolling() { if (this.poll) clearInterval(this.poll); this.poll = null; }

  /** Done: stop recording; the text goes in the box when the last part is transcribed. */
  async stop(): Promise<void> {
    if (this.view.phase === "starting") { await this.cancel(); return; }
    if (this.view.phase !== "recording") return;
    this.mic?.stop();
    this.mic = null;
    const rest = this.cutter.flush();
    if (rest && rest.length > 1600) this.send(rest);
    const id = this.view.id!;
    const total = this.seq;
    this.set({ phase: "transcribing", level: 0 });
    await this.uploads;
    if (this.view.id !== id) return;
    try {
      this.finished = true;
      const r = await this.call({ op: "finish", id, total });
      if (r.recording) this.apply(r.recording);
      if (this.busy) this.startPolling(id);
    } catch (error) {
      this.set({ phase: "failed", message: textNow()("app.dictation.errorSaved", { error: error instanceof Error ? error.message : String(error) }) });
    }
  }

  /** Esc or ×: drop this one (the engine keeps its audio 24 h). */
  async cancel(): Promise<void> {
    const id = this.view.id;
    this.generation++;
    this.mic?.stop();
    this.mic = null;
    this.stopPolling();
    this.set({ ...IDLE });
    if (id) await this.call({ op: "cancel", id }).catch(() => undefined);
  }

  async retry(): Promise<void> {
    const id = this.view.id;
    if (!id) return;
    this.set({ phase: "transcribing", message: null });
    try {
      const r = await this.call({ op: "retry", id });
      this.finished = true;
      if (r.recording) this.apply(r.recording);
      if (this.busy) this.startPolling(id);
    } catch (error) {
      this.set({ phase: "failed", message: error instanceof Error ? error.message : String(error) });
    }
  }

  async download(): Promise<void> {
    const id = this.view.id;
    if (!id) return;
    const file = await this.call({ op: "wav", id });
    if (file.wav) downloadWav(file.wav, file.name ?? `dictation-${id}.wav`);
  }

  /** Close the failed or error bar. A failed recording stays in the dictation plugin's Settings. */
  dismiss(): void {
    if (this.busy) return;
    this.generation++;
    this.stopPolling();
    this.set({ ...IDLE });
  }

  /** The owning box went away. Mid-recording that stops (keeps it), never cancels. */
  release(owner: string): void {
    if (this.view.owner !== owner) return;
    this.insert = null;
    if (this.view.phase === "recording") void this.stop();
    else if (this.view.phase === "starting") void this.cancel();
    else if (!this.busy) this.dismiss();
  }

  /** The recording as the engine has it now. */
  apply(r: EngineRecording): void {
    if (r.id !== this.view.id) return;
    this.serverPending = r.pending;
    if (r.state === "cancelled") return;
    if (r.state === "failed" && this.finished) {
      this.stopPolling();
      this.set({ phase: "failed", text: r.text, message: r.error ?? textNow()("app.dictation.engineFailed") });
      return;
    }
    if (r.state === "done" && this.finished && this.view.phase === "transcribing") {
      this.stopPolling();
      const text = r.text.trim();
      const insert = this.insert;
      this.set({ ...IDLE });
      // Only text that reached a box starts the engine's 24 h clock; an orphan stays in the dictation plugin's Settings.
      if (text && !insert) { this.deps.orphaned?.(text); return; }
      if (text) insert!(text);
      void this.call({ op: "inserted", id: r.id }).catch(() => undefined);
      return;
    }
    if (r.text !== this.view.text) this.set({ text: r.text });
  }
}
