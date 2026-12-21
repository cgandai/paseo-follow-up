One file per PR that grows the compiled client past `GROWTH_ALLOWANCE` (`scripts/client-size.mjs`, invariant 1031):

```
raw: 9000
gzip: 3000

What grew the client and why it needs these bytes.
```

The numbers are the growth over the allowance this file covers. Only files the PR adds count, so a merged file never
covers a later PR. Name it after the change, never edit another PR's file.

A merge train (a `train/` branch of this repository, never a fork) is judged per member (`trainMembers`, 2026-12-21): a member's file lands in the member's own PR, and a
train needs a file of its own only for growth in its own commits. Train files are no longer needed to split a train's sum.
Each member is measured alone on the train's base, so merge order never changes the verdict; merge a stack bottom first.
