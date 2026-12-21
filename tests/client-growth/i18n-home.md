raw: 4600
gzip: 1600

Home's text moves into keys (shared/text/home.ts read with tr() in client/home*.tsx, client/brief*.tsx, client/catch-up.tsx,
client/more-context.tsx and client/daily-message.tsx). With keys shipped as short ids (invariant 1092), it measured
+7,590 raw / +2,425 gzip over main 38df8722. After merging main 9d1f115e (#1120), the same-runner PR check measures
+8,585 raw / +2,787 gzip. This declaration plus the fixed allowance covers the current measured cost of the table
entries and one tr() call per string, with a little room for the merge. The global cap and allowance are unchanged.
