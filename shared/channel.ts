/**
 * Channels: outside chat lines into the Assistant (docs/channels.md). A channel brings the developer's text in from
 * somewhere other than Paseo (Telegram is the first) and carries the Assistant's replies back. Everything here is
 * channel-neutral; one file per channel holds its transport (`server/telegram-api.ts`, `server/telegram-poller.ts`).
 */

/** The channels Follow-up knows. One entry per transport; the rest of Follow-up reads only `ChannelId`. */
export const CHANNELS = ["telegram"] as const;
export type ChannelId = (typeof CHANNELS)[number];

/**
 * A channel's transport, as its status line shows it. `off`: not configured (no token), nothing runs. `polling`: one
 * request open, waiting for messages. `backoff`: the last request failed, the next waits `retryInMs`. `conflict`:
 * something else reads this bot's messages (another poller or a webhook). `unauthorized`: the service refused the
 * credentials; nothing runs until they change.
 */
export type TransportState = "off" | "polling" | "backoff" | "conflict" | "unauthorized";

export type TransportStatus = {
  state: TransportState;
  /** Failed requests in a row (0 after a success). */
  failures: number;
  /** The last error in plain words, never a credential or a URL that carries one. */
  lastError: string | null;
  /** When the last request succeeded, ms since the epoch. */
  lastOkAt: number | null;
  /** While backing off: how long until the next request. */
  retryInMs: number | null;
};

export const TRANSPORT_OFF: TransportStatus = { state: "off", failures: 0, lastError: null, lastOkAt: null, retryInMs: null };

/** Exponential backoff with full jitter: `min * 2^(failures-1)`, capped at `max`, then a random part of it (at least `min`). */
export function backoffMs(failures: number, { min = 1_000, max = 60_000, random = Math.random } = {}): number {
  const ceiling = Math.min(max, min * 2 ** Math.max(0, failures - 1));
  return Math.max(min, Math.round(ceiling * random()));
}
