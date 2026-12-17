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
- **Nothing lost, nothing twice.** Each poll's updates are written first to a journal, `telegram/inbox.json`
  (atomic, deduped by `update_id`). Only then does the offset (`telegram/offset.json`) move past them. The journal
  drains in order: each update goes to the handler and is marked done once the handler returns. A throw or a crash
  leaves it pending, and it's tried again with backoff and on the next start. After `MAX_TRIES` failures it's set
  aside as failed (kept, counted and logged), so one bad message never blocks the rest. An update Telegram sends
  twice or late is recognised by its id (the last `DONE_KEPT` done ids are kept) and handled once. Stopping waits
  `STOP_WAIT_MS` at most for the update in hand. Both files key their content by a one-way hash of the token
  (`botKey`), because update ids are per bot.
- **Backoff.** A failed request waits 1 s, doubling up to 60 s with jitter. Telegram's 429 `retry_after` wins when
  it is longer. A 409 (another poller or a webhook holds the bot) is `conflict` and waits the maximum. A 401/404
  (the token is wrong or revoked) is `unauthorized`: polling stops until the token changes.
- **The token never leaves the API module.** It is part of every request URL (`/bot<token>/...`), so every error,
  log line and status goes through `redact`. A network failure, a timeout or an API error never carries it
  (tests/telegram-poller.test.ts forces each one).

### The token

The developer attaches the bot token with Attach Secrets (`TELEGRAM_BOT_TOKEN`), and Connect (`follow.telegram-act` `connect`) gets that file's path. Attach Secrets deletes its file after a day, so the worker reads it once:
only a regular, token-shaped file under `$PASEO_HOME/secrets`, never a link out of that folder. It checks the token
with Telegram (`getMe`, which must be a bot) and keeps its own copy at `telegram/token`, mode 0600
(`server/telegram.ts`, `TelegramChannel`).

- Only `server/telegram.ts` and the poller read the copy. No RPC, tool, status, log line or error carries it.
  Settings show only whether a bot is connected and its @username.
- The copy stays out of settings sync, workspace transfer bundles and Report an issue's diagnostics. None of them
  reads `telegram/` (tests/telegram-pairing.test.ts guards it).
- Disconnect (`follow.telegram-act` `disconnect`) deletes the copy, the offset, the journal and pairing. Connecting another
  bot replaces the copy and resets pairing (the same bot again keeps it).

### Pairing

Only paired people reach the Assistant. Pair (`follow.telegram-act` `pair`) makes a one-time code: 6 characters from an
alphabet without look-alikes, valid 10 minutes (`CODE_TTL_MS`), voided after 5 wrong tries over all senders
(`CODE_TRIES`), kept in `pairing.json` as a hash and on screen only while it's open. The developer sends it to the
bot, or opens `https://t.me/<bot>?start=<code>`, and whoever sends it in a private chat is paired. Everything else
(people not paired, groups, other bots, wrong codes) is dropped unanswered and counted. Unpair
(`unpair`) removes one person or everyone.

### Settings and tools

`follow.telegram-status` (`telegram_status`) reads the channel. `follow.telegram-act` (`telegram_act`, planned) runs the
same handler as each button: `connect` (it takes the secret's path, and the agent never reads the file), `pair`,
`unpair` and `disconnect`.

### Tests

`tests/support/fake-telegram.ts` is a local fake of the Bot API on 127.0.0.1. It serves `getMe`, a real long-polling
`getUpdates` that answers early when a test pushes an update, and `sendMessage`. It can also fail calls on purpose.
Tests and CI never call the real API. Every name and number in them is invented.
