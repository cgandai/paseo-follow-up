raw: 22500
gzip: 5800

Home's text moves into keys (shared/text/home.ts read with tr() in client/home*.tsx, client/brief*.tsx, client/catch-up.tsx,
client/more-context.tsx and client/daily-message.tsx): each string now ships as its English plus a key name and a tr() call,
measured +25,468 raw / +6,609 gzip over main a6425aa6 on 2026-12-20, which is this file's numbers plus the allowance, with a
little room for the merge.
