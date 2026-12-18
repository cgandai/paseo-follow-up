// The commit CI compares this checkout with: the same-runner round's base (scripts/scale-paired.mjs, invariant 919) and
// the server fingerprint's (scripts/server-fingerprint.mjs, same-server-skips-memory-gates). It gathers what
// scale-budget.mjs pairedBase decides from: the checkout's parents, the event, a push's before and a release's tag.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pairedBase } from "./scale-budget.mjs";

const exec = promisify(execFile);

/** pairedBase for this checkout and CI event: { base, head, from, error }. */
export async function resolvePairedBase({ env = process.env, cwd = process.cwd() } = {}) {
  const git = async (...args) => (await exec("git", args, { cwd })).stdout.trim();
  const parents = (await git("rev-list", "--parents", "-n", "1", "HEAD")).split(" ").slice(1);
  const head = await git("rev-parse", "HEAD");
  const event = env.GITHUB_EVENT_NAME ?? ""; const ref = env.GITHUB_REF ?? "";
  const before = env.PAIRED_BEFORE || null;
  const beforeIsAncestor = !!before && !/^0+$/.test(before) && await git("merge-base", "--is-ancestor", before, "HEAD").then(() => true, () => false);
  const releaseTag = event === "push" && /^refs\/heads\/release\//.test(ref) ? await git("describe", "--tags", "--abbrev=0", "--match", "v[0-9]*", "--exclude", "*-*", "HEAD^").then(t => git("rev-parse", `${t}^{commit}`), () => null) : null;
  const mergeBase = event === "push" || parents.length > 1 ? null : await git("merge-base", "origin/main", "HEAD").catch(() => null);
  return { head, ...pairedBase({ event, ref, head, parents, before, beforeIsAncestor, releaseTag, mergeBase }) };
}
