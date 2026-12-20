import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "./atomic-write";
import { backoffMs, channelInput, type ChannelTarget } from "../shared/channel";
import { MissingFilesScope, type SlackClip, type SlackMessage, type SlackPress } from "./slack";
import { NeedsFfmpeg } from "./slack-voice";
import { UnreadableVoice, type VoiceResult } from "./telegram-voice";
import type { SlackApi, SlackBlock } from "./slack-api";
import { slackText } from "./slack-text";

/**
 * The developer's Slack DMs, into Follow-up (docs/channels.md#slack-conversation): collected, routed, delivered once,
 * and the answers back in the thread.
 *
 * - **A stream of thoughts is one input**, as on Telegram: a lone message goes after `firstMs` (3 s); one within
 *   `quietMs` (30 s) of the one before makes a stream that goes as ONE message once it's been quiet.
 * - **Threads.** Every answer goes in the thread of the developer's message it answers. A reply in a thread where an
 *   agent answered goes to that agent; anything else goes to the Assistant.
 * - **Nothing lost or twice.** Everything is saved to `slack/inbound.json` before the envelope leaves the socket's
 *   journal. A batch is frozen before its first try and goes again unchanged under the same key
 *   (`slack:<app>:<dm>:<first ts>-<last ts>`); the receiver's queue takes each key once. The state is per app.
 * - **Text only for now.** A message with only a file or a clip gets one line saying so and goes nowhere.
 */

export type SlackInboundOptions = {
  directory: string;
  /** The connected app's key (ts and ids are per workspace and app, so the state is too), or null. */
  app: () => Promise<string | null>;
  /** The Web API with the kept bot token, or null when not connected. */
  withApi: <T>(fn: (api: SlackApi) => Promise<T>) => Promise<T | null>;
  /** One batch to its target, idempotent by `key`. */
  deliver: (target: ChannelTarget, text: string, key: string) => Promise<void>;
  /** The hook every outgoing text passes through (the tokens always cut out). Null drops it. */
  filter?: (text: string) => string | null | Promise<string | null>;
  /** Decisions sent here (server/telegram-decisions.ts as ChannelDecisions): a press, and typed answers they claim. */
  decide?: {
    press: (dm: string, value: string) => Promise<string | null>;
    claims: (dm: string, threadTs: string | null, text: string) => Promise<boolean>;
    typed: (dm: string, threadTs: string | null, text: string) => Promise<string | null>;
  };
  /** A voice clip to text (download + server/slack-voice.ts); absent, a clip gets the text-only line. */
  transcribe?: (clip: SlackClip) => Promise<VoiceResult>;
  write?: (path: string, text: string) => Promise<void>;
  quietMs?: number;
  firstMs?: number;
  retryMs?: number;
  now?: () => number;
  log?: (line: string) => void;
};

type Item = { key: string; ts: string; root: string; text: string; at: number; target: ChannelTarget; kind?: "text" | "voice"; seconds?: number; transcribing?: SlackClip };
type Batch = { key: string; target: ChannelTarget; items: Item[] };
type Thread = { root: string; target: ChannelTarget };
type Sent = { key: string; ts: string };
type State = {
  version: 1; app?: string | null; dm: string | null; items: Item[]; batches: Batch[]; lastAt: number; prevAt?: number;
  /** The developer's newest message: its ts, and the thread an answer to it goes in. */
  last: { ts: string; root: string } | null;
  seen: string[]; delivered: string[]; threads: Thread[]; sent: Sent[];
};
export type SlackReplyResult = { sent: boolean; ts: string | null; duplicate?: true; filtered?: true };
export type SlackButton = { text: string; data: string };

export const QUIET_MS = 30_000;
export const FIRST_MS = 3_000;
const SEEN_KEPT = 1000, DELIVERED_KEPT = 200, THREADS_KEPT = 500, SENT_KEPT = 500;
const ASSISTANT: ChannelTarget = { kind: "assistant" };
const sameTarget = (a: ChannelTarget, b: ChannelTarget) => a.kind === b.kind && (a.kind === "assistant" || a.agentId === (b as { agentId: string }).agentId);
const EMPTY = (): State => ({ version: 1, dm: null, items: [], batches: [], lastAt: 0, last: null, seen: [], delivered: [], threads: [], sent: [] });

/** A message's blocks: its text as one section, then one row of buttons (each label at most 75 characters). */
export function messageBlocks(text: string, buttons: readonly SlackButton[] = []): SlackBlock[] {
  const section: SlackBlock = { type: "section", text: { type: "mrkdwn", text: text.slice(0, 3000) } };
  if (!buttons.length) return [section];
  return [section, { type: "actions", elements: buttons.slice(0, 25).map((b, i) => ({ type: "button", action_id: `follow-up-${i}`, text: { type: "plain_text", text: b.text.slice(0, 75) }, value: b.data.slice(0, 2000) })) }];
}

export class SlackInbound {
  private state: State | null = null;
  private lock: Promise<unknown> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private flushing: Promise<unknown> = Promise.resolve();
  private stopped = false;
  private readonly now: () => number;
  private readonly quietMs: number;
  private readonly firstMs: number;
  private readonly retryMs: number;
  constructor(private readonly o: SlackInboundOptions) {
    this.now = o.now ?? Date.now;
    this.quietMs = o.quietMs ?? QUIET_MS;
    this.firstMs = Math.min(o.firstMs ?? FIRST_MS, this.quietMs);
    this.retryMs = o.retryMs ?? 5_000;
  }

  /** Resume after a start: frozen batches go again, collected ones wait out their quiet. */
  async start(): Promise<void> {
    const s = await this.read();
    for (const item of s.items) if (item.transcribing) void this.transcribeItem(item.key);
    if (s.batches.length) void this.flush(false); else this.schedule();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.timer = this.retryTimer = null;
  }

  /** The developer's DM (the socket's journal: a throw retries it, so everything is saved first). */
  async message(m: SlackMessage): Promise<void> {
    const text = m.text.trim();
    const decides = !!text && !!this.o.decide && await this.o.decide.claims(m.dm, m.threadTs, text);
    const fresh = await this.locked(async () => {
      const s = await this.current();
      if (s.seen.includes(m.key)) return null;
      s.seen = [...s.seen, m.key].slice(-SEEN_KEPT);
      s.dm = m.dm;
      if (decides) { await this.save(); return { kind: "letter" as const }; }
      const root = m.threadTs ?? m.ts;
      const clip = !text && m.clip && this.o.transcribe ? m.clip : null;
      if (!text && !clip) { await this.save(); return { kind: "unsupported" as const, root }; }
      const target = (m.threadTs ? s.threads.find(t => t.root === m.threadTs)?.target : null) ?? ASSISTANT;
      s.items.push({ key: m.key, ts: m.ts, root, text, at: m.at, target, ...(clip ? { kind: "voice" as const, transcribing: clip } : {}) });
      s.prevAt = s.lastAt;
      s.lastAt = this.now();
      s.last = { ts: m.ts, root };
      await this.save();
      return { kind: clip ? "clip" as const : "item" as const };
    });
    if (!fresh) return;
    if (fresh.kind === "letter") {
      // Handled once (as Telegram's commands, invariant 1021): a throw unmarks it so the socket's retry runs it again.
      await this.once(m.key, async () => { const say = await this.o.decide!.typed(m.dm, m.threadTs, text); if (say) await this.post(m.dm, say, m.threadTs ?? m.ts); });
      return;
    }
    if (fresh.kind === "unsupported") { if (m.files) await this.post(m.dm, slackText.textOnly, fresh.root); return; }
    if (fresh.kind === "clip") void this.transcribeItem(m.key);
    this.schedule();
  }

  /** A button under one of the app's messages (a decision's option). */
  async press(p: SlackPress): Promise<void> {
    const fresh = await this.locked(async () => {
      const s = await this.current();
      if (s.seen.includes(p.key)) return false;
      s.seen = [...s.seen, p.key].slice(-SEEN_KEPT);
      await this.save();
      return true;
    });
    if (!fresh || !this.o.decide || !p.value.startsWith("qa:")) return;
    await this.once(p.key, async () => {
      const say = await this.o.decide!.press(p.dm, p.value);
      // Slack shows no toast for a press: a refusal ("Already answered.") goes in the decision's thread.
      if (say && !say.startsWith("Sent:")) await this.post(p.dm, say, p.ts);
    });
  }

  private async once(key: string, run: () => Promise<void>): Promise<void> {
    try { await run(); } catch (error) {
      await this.locked(async () => { const s = await this.current(); s.seen = s.seen.filter(k => k !== key); await this.save(); });
      throw error;
    }
  }

  /**
   * An agent's message to the developer (slack_send) or the line's own (an answer, a decision): mrkdwn, through the
   * filter hook, at most once per `key`. `root` is the thread it goes in: the developer's newest message's when not
   * given, or top level with `root: null` explicitly and no message yet. A reply in its thread goes to `target`.
   */
  async reply(text: string, key: string, target: ChannelTarget, root?: string | null, buttons: readonly SlackButton[] = []): Promise<SlackReplyResult> {
    return this.locked(async () => {
      const s = await this.current();
      const done = s.sent.find(x => x.key === key);
      if (done) return { sent: true, ts: done.ts, duplicate: true as const };
      if (!s.dm) throw new Error("The developer hasn't written to the Slack app yet: once they DM it, answers can go there.");
      const kept = this.o.filter ? await this.o.filter(text) : text;
      if (kept === null) return { sent: false, ts: null, filtered: true as const };
      const labels = await Promise.all(buttons.map(async b => ({ ...b, text: this.o.filter ? await this.o.filter(b.text) : b.text })));
      const thread = root === undefined ? s.last?.root ?? null : root;
      const posted = await this.o.withApi(api => api.postMessage({ channel: s.dm!, text: kept, ...(thread ? { thread_ts: thread } : {}), blocks: messageBlocks(kept, labels.filter((b): b is SlackButton => b.text !== null)) }));
      if (!posted) throw new Error("Slack isn't connected.");
      s.sent = [...s.sent, { key, ts: posted.ts }].slice(-SENT_KEPT);
      const at = thread ?? posted.ts;
      s.threads = [...s.threads.filter(t => t.root !== at), { root: at, target }].slice(-THREADS_KEPT);
      await this.save();
      return { sent: true, ts: posted.ts };
    });
  }

  /** Rewrite a message the app sent (a settled decision): through the filter, its buttons gone. */
  async edit(dm: string, ts: string, text: string): Promise<void> {
    const kept = this.o.filter ? await this.o.filter(text) : text;
    if (kept === null) return;
    await this.o.withApi(api => api.update({ channel: dm, ts, text: kept, blocks: messageBlocks(kept) }));
  }

  /**
   * A clip to text, then into its batch; the batch waits while any clip in it is transcribing. A clip that can't be read
   * leaves the batch with one line in its thread saying why (no ffmpeg, no files:read scope, a bad file).
   */
  private async transcribeItem(key: string): Promise<void> {
    const item = (await this.read()).items.find(i => i.key === key);
    if (!item?.transcribing || !this.o.transcribe) return;
    let result: VoiceResult | null = null, why: string | null = null;
    try { result = await this.o.transcribe(item.transcribing); } catch (error) {
      const message = String((error as Error)?.message ?? error);
      why = error instanceof NeedsFfmpeg ? slackText.clipNeedsFfmpeg : error instanceof MissingFilesScope ? slackText.clipNeedsScope
        : error instanceof UnreadableVoice ? slackText.clipUnreadable(/\((.*)\)\.$/.exec(message)?.[1] ?? message) : slackText.clipFailed(message);
      this.o.log?.(`slack: a clip couldn't be transcribed: ${message.slice(0, 200)}`);
    }
    if (this.stopped) return;
    const dm = await this.locked(async () => {
      const s = await this.read();
      const at = s.items.findIndex(i => i.key === key);
      if (at < 0) return null;
      if (result && result.text) { s.items[at] = { ...s.items[at], text: result.text, seconds: result.seconds, transcribing: undefined }; }
      else { s.items.splice(at, 1); why ??= slackText.clipUnreadable("no words in it"); }
      await this.save();
      return s.dm;
    });
    if (why && dm) await this.post(dm, why, item.root);
    this.schedule(0);
  }

  /** The DM and the thread of the developer's newest message (where an answer goes), or null before any. */
  async lastMessage(): Promise<{ dm: string; root: string } | null> {
    const s = await this.read();
    return s.dm && s.last ? { dm: s.dm, root: s.last.root } : null;
  }
  /** The DM, once the developer wrote. */
  async dm(): Promise<string | null> { return (await this.read()).dm; }
  /** When the developer last wrote (ms), or null. */
  async lastAt(): Promise<number | null> { const s = await this.read(); return s.lastAt || null; }

  /** What's collected and waiting (status and tests). */
  async pending(): Promise<{ items: number; batches: number }> {
    const s = await this.read();
    return { items: s.items.length, batches: s.batches.length };
  }

  private schedule(delayMs?: number): void {
    if (this.stopped || !this.state?.items.length || this.transcribing(this.state)) return; // a clip in transcription reschedules when it ends
    if (this.timer) clearTimeout(this.timer);
    const s = this.state;
    const wait = delayMs ?? Math.max(0, s.lastAt + this.waitFor(s) - this.now());
    this.timer = setTimeout(() => { this.timer = null; void this.flush(false); }, wait);
    (this.timer as { unref?: () => void }).unref?.();
  }

  private transcribing(s: State): boolean { return s.items.some(i => i.transcribing); }

  private waitFor(s: State): number {
    const lone = s.items.length <= 1 && s.lastAt - (s.prevAt ?? 0) >= this.quietMs;
    return lone ? this.firstMs : this.quietMs;
  }

  private flush(now: boolean): Promise<void> {
    const run = this.flushing.then(() => this.flushOnce(now));
    this.flushing = run.catch(error => { this.o.log?.(`slack: flush failed: ${String((error as Error)?.message ?? error)}`); this.retry(); });
    return run;
  }

  private async flushOnce(now: boolean): Promise<void> {
    const plan = await this.locked(async () => {
      const s = await this.current();
      const due = !this.transcribing(s) && (now || this.now() >= s.lastAt + this.waitFor(s));
      if (s.items.length && due) {
        const app = s.app ?? "app";
        const out: Batch[] = [];
        for (const item of s.items) {
          const last = out[out.length - 1];
          if (last && sameTarget(last.target, item.target)) last.items.push(item);
          else out.push({ key: "", target: item.target, items: [item] });
        }
        for (const b of out) b.key = `slack:${app}:${s.dm}:${b.items[0].ts}-${b.items[b.items.length - 1].ts}`;
        s.batches = [...s.batches, ...out];
        s.items = [];
        await this.save();
      }
      return { batches: [...s.batches], early: s.items.length > 0 && !due };
    });
    for (const batch of plan.batches) {
      if (!(await this.read()).delivered.includes(batch.key)) {
        try {
          await this.o.deliver(batch.target, channelInput({ channel: "slack", name: "", items: batch.items.map(i => ({ kind: i.kind ?? "text", text: i.text, at: i.at, ...(i.seconds !== undefined ? { seconds: i.seconds } : {}) })) }), batch.key);
        } catch (error) {
          this.o.log?.(`slack: delivering a batch failed: ${String((error as Error)?.message ?? error)}`);
          this.retry();
          if (plan.early) this.schedule();
          return;
        }
      }
      await this.locked(async () => {
        const st = await this.read();
        st.delivered = [...st.delivered.filter(k => k !== batch.key), batch.key].slice(-DELIVERED_KEPT);
        st.batches = st.batches.filter(b => b.key !== batch.key);
        await this.save();
      });
    }
    this.failures = 0;
    if (plan.early) this.schedule();
  }

  private retry(): void {
    if (this.stopped) return;
    this.failures++;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => { this.retryTimer = null; void this.flush(false); }, backoffMs(this.failures, { min: this.retryMs, max: 60_000 }));
    (this.retryTimer as { unref?: () => void }).unref?.();
  }

  /** The line's own short note (text only, a refusal): through the filter, never twice for the same words in a thread. */
  private async post(dm: string, text: string, root: string): Promise<void> {
    const kept = this.o.filter ? await this.o.filter(text) : text;
    if (kept === null) return;
    try { await this.o.withApi(api => api.postMessage({ channel: dm, text: kept, thread_ts: root })); }
    catch (error) { this.o.log?.(`slack: sending failed: ${String((error as Error)?.message ?? error)}`); }
  }

  private locked<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn, fn).catch(error => { this.state = null; throw error; });
    this.lock = run.catch(() => undefined);
    return run;
  }
  private async read(): Promise<State> {
    if (this.state) return this.state;
    try {
      const s = JSON.parse(await readFile(join(this.o.directory, "inbound.json"), "utf8")) as State;
      if (s?.version === 1 && Array.isArray(s.items)) { this.state = { ...EMPTY(), ...s }; return this.state; }
    } catch { /* none yet */ }
    this.state = EMPTY();
    return this.state;
  }
  /** The state for this app: another app's (or workspace's) ts, threads and keys mean nothing here. */
  private async current(): Promise<State> {
    const s = await this.read();
    const app = await this.o.app().catch(() => null);
    if (app !== null && (s.app ?? null) !== app) { s.seen = []; s.threads = []; s.delivered = []; s.sent = []; s.dm = null; s.last = null; s.app = app; }
    return s;
  }
  private async save(): Promise<void> {
    if (this.stopped) throw new Error("Slack inbound stopped.");
    const path = join(this.o.directory, "inbound.json");
    const text = JSON.stringify(this.state);
    if (this.o.write) await this.o.write(path, text); else await writeFileAtomic(path, text, { mkdir: true });
  }
}
