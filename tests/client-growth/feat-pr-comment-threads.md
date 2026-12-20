raw: 512
gzip: 256

Description comments as resolvable threads plus landing on a quote (client/pr-review.tsx, client/pr-detail.tsx,
client/text-image.tsx, shared/pr-review.ts, shared/text/prs.ts): the sent threads drawn back in place, the labelled
quote link, the highlight and pulse on landing, Undo after a delete and the kept composer draft. Measured +3,856 raw /
+1,412 gzip over main on 2026-12-20 after merging main (main's reading-size change moved the gzip by ~160 B), which
is the allowance plus 132 B gzip; this file covers that with a little room.
