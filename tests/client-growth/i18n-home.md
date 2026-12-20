raw: 21500
gzip: 5400

Home's text moves into keys (shared/text/home.ts read with tr() in client/home*.tsx, client/brief*.tsx, client/catch-up.tsx,
client/more-context.tsx and client/daily-message.tsx): measured +25,267 raw / +6,566 gzip over main a6425aa6 on 2026-12-20,
which is this file's numbers plus the allowance, with a little room for the merge. English ships once (in the table); the
growth is the key names, written at each call site and again in the table (~2.1 KB gzip of it at the call sites alone),
which only a build-time key shortener for every area would remove, a separate change.
