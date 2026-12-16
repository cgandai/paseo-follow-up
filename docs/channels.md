# Channels: outside chat lines into the Assistant

A channel is a chat line to the Assistant from outside Paseo. The developer writes there, the Assistant gets the
message marked with its channel, and it answers there through a tool. Telegram is the first channel. Everything
channel-neutral lives in `shared/channel.ts` (`CHANNELS`, `TransportStatus`, `backoffMs`). Each channel adds its own
transport files and nothing else, so another channel fits later without new concepts.

## Telegram

### Transport

- **Outbound only.** Follow-up calls the Bot API over HTTPS (`server/telegram-api.ts`: `getMe`, `getUpdates`,
  `sendMessage`). Messages come in through long polling. There is no webhook, no listening port and no tunnel.
- **One poller per worker** (`server/telegram-poller.ts`, `TelegramPoller`). At most one `getUpdates` request is open
  at a time, however many agents or windows there are. With no token nothing runs: no request and no timer, until
  `wake()`.
- **Offset.** Updates go to the handler before the offset moves past them. The offset is saved to
  `telegram/offset.json`, so a restart never drops a message (handlers dedupe by `update_id`). The file keys the
  offset by a one-way hash of the token (`botKey`), because update ids are per bot.
- **Backoff.** A failed request waits 1 s, doubling up to 60 s with jitter. Telegram's 429 `retry_after` wins when
  it is longer. A 409 (another poller or a webhook holds the bot) is `conflict` and waits the maximum. A 401/404
  (the token is wrong or revoked) is `unauthorized`: polling stops until the token changes.
- **The token never leaves the API module.** It is part of every request URL (`/bot<token>/...`), so every error,
  log line and status goes through `redact`. A network failure, a timeout or an API error never carries it
  (tests/telegram-poller.test.ts forces each one).

### Tests

`tests/support/fake-telegram.ts` is a local fake of the Bot API on 127.0.0.1. It serves `getMe`, a real long-polling
`getUpdates` that answers early when a test pushes an update, and `sendMessage`. It can also fail calls on purpose.
Tests and CI never call the real API. Every name and number in them is invented.
