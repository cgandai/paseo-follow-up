#!/usr/bin/env bash
# cg-sync: rebase the cgandai patch (docs/cgandai-fork.md) onto the newest upstream Follow-up release, check it,
# release it and update the installed plugin. Run hourly by an agent, from a clone with an `upstream` remote.
#
#   scripts/cg-sync.sh              look for a new upstream release and ship it (or finish a ship that stopped halfway)
#   scripts/cg-sync.sh --continue   after resolving a conflict (exit 2) or fixing a check (exit 3): check and ship
#   scripts/cg-sync.sh --dry-run    everything but push, tag, release and install
#
# Exit: 0 shipped or nothing to do · 1 setup or ship error · 2 rebase conflict, left in progress · 3 checks failed
set -euo pipefail

# Run from a copy: the checkouts and rebases below rewrite this file, and bash reads a script as it goes.
if [ -z "${CG_SYNC_COPY:-}" ]; then
  copy=$(mktemp "${TMPDIR:-$HOME/.cache}/cg-sync.XXXXXX")
  cp "$0" "$copy"
  CG_SYNC_COPY="$copy" exec bash "$copy" "$@"
fi
trap 'rm -f "$CG_SYNC_COPY"' EXIT

PATCH=cg/inline-decorators
RELEASE=cg/release
REPO=cgandai/paseo-follow-up
PLUGIN_ID=follow-up
MODE=run
case "${1:-}" in
  --continue) MODE=continue ;;
  --dry-run) MODE=dry ;;
  "") ;;
  *) echo "usage: scripts/cg-sync.sh [--continue|--dry-run]" >&2; exit 1 ;;
esac

cd "$(git rev-parse --show-toplevel)"
git remote get-url upstream >/dev/null 2>&1 || { echo "cg-sync: no 'upstream' remote" >&2; exit 1; }
LOG_DIR="${CG_SYNC_LOG_DIR:-$HOME/.cache/cg-sync}"
mkdir -p "$LOG_DIR"

rebasing() { [ -d "$(git rev-parse --git-path rebase-merge)" ] || [ -d "$(git rev-parse --git-path rebase-apply)" ]; }
# Release tags only: v1.2.3, never a beta. Read whole (no `head`): under pipefail a closed pipe is a failure.
latest_release() { git tag -l 'v[0-9]*' --sort=-v:refname | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | sed -n 1p; }
base_of() { git describe --tags --abbrev=0 --match 'v[0-9]*' --exclude '*-*' "$1"; }
# Our tags and branches only: upstream's tags come from upstream, with --force, so a moved one never blocks a run.
fetch_origin() { git fetch -q origin '+refs/heads/*:refs/remotes/origin/*' '+refs/tags/cg-v*:refs/tags/cg-v*'; }
# The installed follow-up plugin's source remote and revision, or nothing when it isn't installed.
installed() {
  paseo plugin ls --json | python3 -c '
import json, sys
for p in json.load(sys.stdin):
    if p.get("id") == sys.argv[1]:
        i = p.get("installation") or {}
        print((i.get("identity") or {}).get("remote", ""), i.get("currentRevision", ""))' "$PLUGIN_ID"
}

# Tag and release HEAD unless a cg tag already points at it. Next number: highest existing + 1.
release_head() {
  local version=$1 latest=$2 tag n
  tag=$(git tag -l "cg-v${version}.*" --points-at HEAD | sed -n 1p)
  if [ -z "$tag" ]; then
    # A version with no cg tag yet matches nothing: under pipefail that would end the script here.
    n=$(git tag -l "cg-v${version}.*" | sed "s/^cg-v${version}\.//" | { grep -E '^[0-9]+$' || true; } | sort -n | tail -n 1)
    n=$(( ${n:-0} + 1 ))
    tag="cg-v${version}.${n}"
    git tag -a "$tag" -m "Follow-up $latest with the cgandai inline-decorators patch"
  fi
  git push -q origin "refs/tags/$tag"
  if ! gh release view "$tag" -R "$REPO" >/dev/null 2>&1; then
    gh release create "$tag" -R "$REPO" --verify-tag --title "Follow-up $latest + inline decorators (${tag##*.})" \
      --notes "Upstream [$latest](https://github.com/tomgrin10/paseo-follow-up/releases/tag/$latest) with the cgandai inline-decorators patch (docs/cgandai-fork.md)." >/dev/null
  fi
  echo "cg-sync: released $tag"
}

# Point the installed plugin at the release branch, when the installed plugin is this fork.
install_release() {
  local remote rev want
  read -r remote rev < <(installed || true) || true
  want=$(git rev-parse "origin/$RELEASE")
  case "$remote" in
    *"$REPO"*) ;;
    *) echo "cg-sync: the installed $PLUGIN_ID is not $REPO (${remote:-not installed}); skipped the install"; return 0 ;;
  esac
  if [ "$rev" = "$want" ]; then echo "cg-sync: installed $PLUGIN_ID is at $want"; return 0; fi
  if ! paseo plugin update "$PLUGIN_ID" --ref "$RELEASE" --json >"$LOG_DIR/install.log" 2>&1; then
    echo "cg-sync: INSTALL FAILED; log: $LOG_DIR/install.log" >&2
    return 1
  fi
  echo "cg-sync: installed $PLUGIN_ID updated to $want"
}

# Typecheck and test; a test file that fails is run once more on its own (Node 24 can crash a test process on exit
# after every test in it passed), and only a second failure counts.
check() {
  local log="$LOG_DIR/check.log" failed f
  if { npm ci --no-audit --no-fund && npm run typecheck && npm test; } >"$log" 2>&1; then return 0; fi
  grep -qE "error TS|npm ERR" "$log" && return 1
  failed=$(grep -oE '^(✖ |test at )tests/[A-Za-z0-9._/-]+\.test\.ts' "$log" | sed -E 's/^(✖ |test at )//' | sort -u)
  [ -n "$failed" ] || return 1
  for f in $failed; do
    echo "cg-sync: $f failed; running it once more" >&2
    npx tsx --test --test-timeout=180000 --import ./tests/hermetic-env.mjs "$f" >>"$LOG_DIR/retry.log" 2>&1 || return 1
  done
}

fetch_origin
if [ "$MODE" != continue ]; then
  git fetch -q upstream --tags --force
  git fetch -q upstream '+refs/heads/main:refs/remotes/upstream/main'
  latest=$(latest_release)
  [ -n "$latest" ] || { echo "cg-sync: upstream has no release tag" >&2; exit 1; }
  base=$(base_of "origin/$PATCH")
  if [ "$latest" = "$base" ]; then
    # Nothing new upstream. Finish a ship an earlier run left halfway: the tag and release, then the install.
    if [ "$MODE" = dry ]; then echo "cg-sync: up to date (patch on $base)"; exit 0; fi
    if [ -z "$(git tag -l 'cg-v*' --points-at "origin/$RELEASE")" ]; then
      git checkout -q -B "$PATCH" "origin/$PATCH"
      release_head "${latest#v}" "$latest"
    fi
    install_release || exit 1
    echo "cg-sync: up to date (patch on $base, latest upstream release $latest)"
    exit 0
  fi
  if [ -n "$(git status --porcelain --untracked-files=no)" ] || rebasing; then
    echo "cg-sync: working tree is busy (uncommitted changes or a rebase in progress); finish it, then --continue" >&2
    exit 1
  fi
  echo "cg-sync: upstream released $latest; rebasing $PATCH from $base"
  git checkout -q -B "$PATCH" "origin/$PATCH"
  if ! git rebase -q --onto "$latest" "$base" "$PATCH"; then
    echo "cg-sync: CONFLICT rebasing onto $latest. Resolve the files below, git add them, git rebase --continue, then scripts/cg-sync.sh --continue" >&2
    git diff --name-only --diff-filter=U >&2
    exit 2
  fi
else
  rebasing && { echo "cg-sync: a rebase is still in progress; finish it first" >&2; exit 2; }
  [ "$(git branch --show-current)" = "$PATCH" ] || { echo "cg-sync: --continue expects $PATCH checked out" >&2; exit 1; }
  [ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "cg-sync: commit the fix to $PATCH first" >&2; exit 1; }
fi

latest=$(base_of HEAD)
echo "cg-sync: checking $PATCH on $latest"
if ! check; then
  echo "cg-sync: CHECKS FAILED on $latest; logs: $LOG_DIR/check.log, $LOG_DIR/retry.log" >&2
  grep -hE "^✖ |error TS" "$LOG_DIR/check.log" "$LOG_DIR/retry.log" 2>/dev/null | sort -u | sed -n 1,20p >&2 || true
  exit 3
fi
grep -E "^ℹ (tests|pass|fail) " "$LOG_DIR/check.log" || true

if [ "$MODE" = dry ]; then
  echo "cg-sync: dry run: checks pass on $latest; would tag, release, push $PATCH and $RELEASE, and update the install"
  exit 0
fi

# Tag and release first, branches second: a run that stops before the branches moved starts over next hour; one that
# stops after finds the release branch tagged and only finishes the install.
release_head "${latest#v}" "$latest"
git push -q --force-with-lease="$PATCH:origin/$PATCH" origin "$PATCH"
git push -q --force origin "$PATCH:$RELEASE"
git push -q origin "refs/remotes/upstream/main:refs/heads/main" || echo "cg-sync: note: could not fast-forward origin/main" >&2
fetch_origin
install_release || exit 1
