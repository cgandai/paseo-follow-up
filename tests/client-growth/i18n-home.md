raw: 4000
gzip: 1400

Home's text moves into keys (shared/text/home.ts read with tr() in client/home*.tsx, client/brief*.tsx, client/catch-up.tsx,
client/more-context.tsx and client/daily-message.tsx). With keys shipped as short ids (invariant 1092) it measured +7,590 raw /
+2,425 gzip over main 38df8722 on 2026-12-20, which is this file's numbers plus the allowance, with a little room for the merge:
the table's entries and a tr() call per string.
