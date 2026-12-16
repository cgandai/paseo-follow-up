import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { writeFileAtomic } from "./atomic-write";
import { backoffMs, TRANSPORT_OFF, type TransportStatus } from "../shared/channel";
import { redact, TelegramError, telegramApi, type TelegramApi, type TgUpdate } from "./telegram-api";

/**
 * The one Telegram long poller in the worker (docs/channels.md#transport). One `getUpdates` request is open at a time,
 * whatever the number of agents or windows; with no token nothing runs at all (no timer, no request) until `wake()`.
 *
 * - **Offset.** Updates are handed to `onUpdates` before the offset moves past them, and the offset is saved, so a
 *   restart never drops a message (a crash mid-handler can repeat one; handlers dedupe by `update_id`). The saved
 *   offset is keyed by a hash of the token: update ids are per bot, and another bot's offset would skip messages.
 * - **Backoff.** A failed request waits `backoffMs(failures)` (1 s doubling to 60 s, jittered); Telegram's 429
 *   `retry_after` wins when it is longer. 409 (another poller or a webhook holds the bot) waits the maximum.
 *   401/404 (the token was revoked or is wrong) stops polling until `wake()`; a wrong token never hammers Telegram.
 * - **Secrets.** The token is read through `token()` for each request and never stored here; every error and log
 *   line goes through `redact`.
 */
export type PollerOptions = {
  token: () => Promise<string | null>;
  onUpdates: (updates: TgUpdate[]) => Promise<void>;
  /** Where the offset is kept (Follow-up's data dir). */
  offsetFile: string;
  api?: (token: string) => TelegramApi;
  /** The long-poll wait Telegram holds a request open for, in seconds. */
  timeoutS?: number;
  backoff?: { min: number; max: number };
  log?: (line: string) => void;
  now?: () => number;
  random?: () => number;
};

type Saved = { version: 1; bot: string; offset: number };

/** A short, one-way id for a token: tells bots apart without keeping the token. */
export const botKey = (token: string) => createHash("sha256").update(token).digest("hex").slice(0, 16);

export class TelegramPoller {
  private status_: TransportStatus = { ...TRANSPORT_OFF };
  private running = false;
  private loop: Promise<void> | null = null;
  private abort: AbortController | null = null;
  private wakeUp: (() => void) | null = null;
  private readonly timeoutS: number;
  private readonly backoff: { min: number; max: number };
  constructor(private readonly o: PollerOptions) {
    this.timeoutS = o.timeoutS ?? 50;
    this.backoff = o.backoff ?? { min: 1_000, max: 60_000 };
  }

  status(): TransportStatus { return { ...this.status_ }; }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.loop = this.run().catch(error => { this.o.log?.(`telegram poller stopped: ${String((error as Error)?.message ?? error)}`); });
  }

  /** Re-read the token now: after connect, disconnect or a token change, and to retry after `unauthorized`. */
  wake(): void {
    this.abort?.abort();
    this.wakeUp?.();
  }

  async stop(): Promise<void> {
    this.running = false;
    this.wake();
    await this.loop;
    this.loop = null;
  }

  private async run(): Promise<void> {
    let lastToken: string | null = null;
    let offset: number | undefined;
    while (this.running) {
      const token = await this.o.token().catch(() => null);
      if (!token) { this.status_ = { ...TRANSPORT_OFF }; lastToken = null; await this.idle(); continue; }
      if (token !== lastToken) { lastToken = token; offset = await this.readOffset(token); this.status_ = { ...TRANSPORT_OFF, state: "polling" }; }
      if (this.status_.state === "unauthorized") { await this.idle(); lastToken = null; continue; }
      const api = (this.o.api ?? (t => telegramApi({ token: t })))(token);
      this.abort = new AbortController();
      try {
        this.status_ = { ...this.status_, state: "polling", retryInMs: null };
        const updates = await api.getUpdates({ ...(offset !== undefined ? { offset } : {}), timeout: this.timeoutS, allowed_updates: ["message", "callback_query"] }, this.abort.signal);
        this.status_ = { state: "polling", failures: 0, lastError: null, lastOkAt: (this.o.now ?? Date.now)(), retryInMs: null };
        if (updates.length) {
          try { await this.o.onUpdates(updates); } catch (error) { this.o.log?.(`telegram: handling updates failed: ${redact(String((error as Error)?.message ?? error), token)}`); }
          offset = Math.max(...updates.map(u => u.update_id)) + 1;
          await this.saveOffset(token, offset);
        }
      } catch (error) {
        if (!this.running) break;
        if (this.abort.signal.aborted) continue; // woken: read the token again
        const e = error instanceof TelegramError ? error : new TelegramError(0, String((error as Error)?.message ?? error));
        const lastError = redact(e.message, token);
        const failures = this.status_.failures + 1;
        if (e.unauthorized) {
          this.status_ = { ...this.status_, state: "unauthorized", failures, lastError, retryInMs: null };
          this.o.log?.(`telegram: ${lastError}; polling stops until the token changes`);
          continue;
        }
        const wait = e.conflict ? this.backoff.max : Math.max(backoffMs(failures, { ...this.backoff, random: this.o.random }), (e.retryAfterS ?? 0) * 1000);
        this.status_ = { ...this.status_, state: e.conflict ? "conflict" : "backoff", failures, lastError, retryInMs: wait };
        this.o.log?.(`telegram: ${lastError}; retrying in ${Math.round(wait / 1000)} s`);
        await this.idle(wait);
      } finally { this.abort = null; }
    }
    this.status_ = { ...TRANSPORT_OFF };
  }

  /** Wait for `wake()` or `stop()`, or `ms` when given. No timer while unconfigured. */
  private idle(ms?: number): Promise<void> {
    if (!this.running) return Promise.resolve();
    return new Promise(resolve => {
      const timer = ms === undefined ? null : setTimeout(done, ms);
      const self = this;
      function done() { if (timer) clearTimeout(timer); if (self.wakeUp === done) self.wakeUp = null; resolve(); }
      this.wakeUp = done;
    });
  }

  private async readOffset(token: string): Promise<number | undefined> {
    try {
      const saved = JSON.parse(await readFile(this.o.offsetFile, "utf8")) as Saved;
      return saved?.version === 1 && saved.bot === botKey(token) && Number.isSafeInteger(saved.offset) ? saved.offset : undefined;
    } catch { return undefined; }
  }

  private async saveOffset(token: string, offset: number): Promise<void> {
    const saved: Saved = { version: 1, bot: botKey(token), offset };
    await writeFileAtomic(this.o.offsetFile, JSON.stringify(saved), { mkdir: true }).catch(error => this.o.log?.(`telegram: saving the offset failed: ${redact(String((error as Error)?.message ?? error), token)}`));
  }
}
