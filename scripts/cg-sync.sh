#!/usr/bin/env bash
# cg-sync: rebase the cgandai patch (docs/cgandai-fork.md) onto the newest upstream Follow-up release, check it,
# release it and update the installed plugin. Run hourly by an agent, from a clone with an `upstream` remote.
#
#   scripts/cg-sync.sh              look for a new upstream release and ship it
#   scripts/cg-sync.sh --continue   after resolving a conflict (exit 2) or fixing a check (exit 3): check and ship
#   scripts/cg-sync.sh --dry-run    everything but push, tag, release and install
#
# Exit: 0 shipped or nothing to do · 1 setup error · 2 rebase conflict, left in progress · 3 checks failed
set -euo pipefail

PATCH=cg/inline-decorators
RELEASE=cg/release
REPO=cgandai/paseo-follow-up
PLUGIN_ID=follow-up
MODE=run
case "${1:-}" in
  --continue) MODE=continue ;;
  --dry-run) MODE=dry ;;
  "") ;;
  *) echo "usage: $0 [--continue|--dry-run]" >&2; exit 1 ;;
esac

cd "$(git rev-parse --show-toplevel)"
git remote get-url upstream >/dev/null 2>&1 || { echo "cg-sync: no 'upstream' remote" >&2; exit 1; }
LOG_DIR="${CG_SYNC_LOG_DIR:-$HOME/.cache/cg-sync}"
mkdir -p "$LOG_DIR"

# Release tags only: v1.2.3, never a beta.
release_tags() { git tag -l 'v[0-9]*' --sort=-v:refname | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' || true; }
base_of() { git describe --tags --abbrev=0 --match 'v[0-9]*' --exclude '*-*' "$1"; }

if [ "$MODE" != continue ]; then
  git fetch -q upstream --tags --force
  git fetch -q upstream '+refs/heads/main:refs/remotes/upstream/main'
  git fetch -q origin --tags
  latest=$(release_tags | head -1)
  [ -n "$latest" ] || { echo "cg-sync: upstream has no release tag" >&2; exit 1; }
  base=$(base_of "origin/$PATCH")
  if [ "$latest" = "$base" ]; then
    echo "cg-sync: up to date (patch on $base, latest upstream release $latest)"
    exit 0
  fi
  if [ -n "$(git status --porcelain --untracked-files=no)" ] || [ -d .git/rebase-merge ] || [ -d .git/rebase-apply ]; then
    echo "cg-sync: working tree is busy (uncommitted changes or a rebase in progress); finish it, then --continue" >&2
    exit 1
  fi
  echo "cg-sync: upstream released $latest; rebasing $PATCH from $base"
  git checkout -q -B "$PATCH" "origin/$PATCH"
  if ! git rebase -q --onto "$latest" "$base" "$PATCH"; then
    echo "cg-sync: CONFLICT rebasing onto $latest. Resolve the files below, git add them, git rebase --continue, then $0 --continue" >&2
    git diff --name-only --diff-filter=U >&2
    exit 2
  fi
else
  if [ -d .git/rebase-merge ] || [ -d .git/rebase-apply ]; then
    echo "cg-sync: a rebase is still in progress; finish it first" >&2
    exit 2
  fi
  [ "$(git branch --show-current)" = "$PATCH" ] || { echo "cg-sync: --continue expects $PATCH checked out" >&2; exit 1; }
  [ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "cg-sync: commit the fix to $PATCH first" >&2; exit 1; }
fi

latest=$(base_of HEAD)
version=${latest#v}
echo "cg-sync: checking $PATCH on $latest"
if ! { npm ci --no-audit --no-fund && npm run typecheck && npm test; } >"$LOG_DIR/check.log" 2>&1; then
  echo "cg-sync: CHECKS FAILED on $latest; log: $LOG_DIR/check.log" >&2
  grep -E "^✖ |error TS" "$LOG_DIR/check.log" | head -20 >&2 || true
  exit 3
fi
grep -E "^ℹ (tests|pass|fail) " "$LOG_DIR/check.log" || true

n=$(( $(git tag -l "cg-v${version}.*" | wc -l) + 1 ))
tag="cg-v${version}.${n}"
if [ "$MODE" = dry ]; then
  echo "cg-sync: dry run: would push $PATCH and $RELEASE, tag $tag and update the installed plugin"
  exit 0
fi

git push -q --force-with-lease="$PATCH" origin "$PATCH"
git push -q --force origin "$PATCH:$RELEASE"
git push -q origin "refs/remotes/upstream/main:refs/heads/main" || echo "cg-sync: note: could not fast-forward origin/main" >&2
git tag -a "$tag" -m "Follow-up $latest with the cgandai inline-decorators patch"
git push -q origin "$tag"
gh release create "$tag" -R "$REPO" --verify-tag --title "Follow-up $latest + inline decorators (cg $n)" \
  --notes "Upstream [$latest](https://github.com/tomgrin10/paseo-follow-up/releases/tag/$latest) with the cgandai inline-decorators patch (docs/cgandai-fork.md)."
echo "cg-sync: released $tag"

# Update the installed copy, if it is this fork.
if paseo plugin ls --json 2>/dev/null | grep -q "$REPO"; then
  paseo plugin update "$PLUGIN_ID" --ref "$RELEASE" && echo "cg-sync: installed plugin updated to $tag"
else
  echo "cg-sync: the installed $PLUGIN_ID is not $REPO; skipped the install"
fi
