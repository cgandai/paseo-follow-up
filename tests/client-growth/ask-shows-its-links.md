raw: 0
gzip: 200

An ask in Needs you links the PRs and issues it names, on every surface. The client reads the numbers out of the text itself (`shared/change-refs.ts`), because each surface draws the same words, and shows a chip for a link the words don't name or a number that could be two PRs. Measured in CI on 4321fd75: +3,879 raw / +1,432 gzip, 152 gzip over the free allowance; the rest is room for a base that moves.
