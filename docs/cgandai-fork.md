# cgandai fork of Follow-up

This fork is upstream [tomgrin10/paseo-follow-up](https://github.com/tomgrin10/paseo-follow-up) plus one small patch,
rebased onto every upstream release tag by an hourly updater. Install it in place of upstream (the plugin id stays
`follow-up`, so saved data carries over):

```bash
paseo plugin add git:cgandai/paseo-follow-up --ref cg/release --id follow-up
```

## The patch: inline decorators

`client/inline-decorators.ts` lets other plugins draw nodes in place of words in the text Follow-up shows: agent
replies, questions, cards and briefs. `RichText` (`client/rich-text.tsx`) asks every registered decorator to split
each run of plain words; code spans, `plain` row titles and search hits are never decorated. The registry lives on
`globalThis` under `Symbol.for("paseo.inline-decorators/v1")`, because Paseo 0.20 has no call for one plugin to reach
into another's screen. The scope a decorator gets is the workspace the surface shows (from `LinkWorkspaceProvider`,
read with `useLinkWorkspace` in `client/open-link.ts`) and the theme's colours where RichText has them.

The first user is gh-refs (cgandai/paseo-plugins), which draws `#123` issue and PR mentions and Paseo `ws:` /
`agent:` tokens as pills there, as it does in Paseo's own chat timeline.

Tests: `tests/inline-decorators.test.ts`.

## Branches and tags

- `main` mirrors upstream `main`.
- `cg/inline-decorators` is the patch, one commit on top of the latest upstream release tag.
- `cg/release` is what gets installed: the same commit as the latest release.
- A release is tagged `cg-v<upstream version>.<n>`, for example `cg-v2.7.5.1`. The prefix keeps upstream's
  `publish-npm` workflow (which listens for `v*` tags) from ever starting; Actions are also off on this fork.

## The updater

`scripts/cg-sync.sh` runs every hour. It fetches upstream, and when there is a release tag newer than the one the patch
sits on, it rebases the patch onto it, runs the checks (`npm run typecheck`, `npm test`), and when they pass pushes
`cg/inline-decorators`, `cg/release` and the new tag, then updates the installed plugin. A conflict or a failing check
stops it with exit code 2 or 3, and the agent that runs it resolves the conflict or fixes the patch and runs it again.
