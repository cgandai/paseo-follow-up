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

A decorator's node may be a function of a fallback: the words as Follow-up would draw them, links included. A
decorator that can't draw yet (still loading, nothing found) returns it, so a tracked PR's `#123` stays a link. Every
node is drawn inside `DecoratorBoundary`: a node that throws while drawing shows that fallback instead of taking down
the surface.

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
sits on, it rebases the patch onto it and runs the checks (`npm run typecheck`, `npm test`; a test file that fails is
run once more on its own, since Node 24 can crash a test process on exit after all its tests passed). When they pass it
tags and releases the commit, then pushes `cg/inline-decorators` and `cg/release`, then updates the installed plugin.
With nothing new upstream it finishes a ship an earlier run left halfway: an untagged `cg/release` is tagged and
released, and an installed plugin behind `cg/release` is updated. A conflict or a failing check stops it with exit code
2 or 3, and the agent that runs it resolves the conflict or fixes the patch and runs it again with `--continue`.
