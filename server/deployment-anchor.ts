import type { Pr, Snapshot } from "../shared/model";
import { deployed } from "../shared/follow-up";

/**
 * What a read may write over the status a PR already has (invariant `merged-stays-merged`). Merged is final on every
 * forge, so a read that says otherwise is an older or lagging one. And a read asked before the one on record is older
 * than it, however late it lands (a slow tick finishing after an action's own read): the record stays. Two exceptions:
 * a merge is true even from a slower read, over a record that isn't merged yet; and a record stamped after `now` was
 * written before the clock stepped back, so its time orders nothing (invariant 309) and it holds no read back.
 */
export function supersedes(next: Snapshot, had: Snapshot | null | undefined, now: number): boolean {
  if (!had) return true;
  if ((had.state === "MERGED") !== (next.state === "MERGED")) return next.state === "MERGED";
  const asked = Date.parse(next.observedAt), before = Date.parse(had.observedAt);
  return before > now || !(asked < before);
}

/** The one way a read's status is written to a workspace's PR. */
export function recordSnapshot(pr: Pr, snapshot: Snapshot, now: number): void {
  if (!supersedes(snapshot, pr.snapshot, now)) return;
  pr.snapshot = snapshot;
  if (snapshot.state !== "MERGED" || !snapshot.mergeCommit || pr.deploymentAnchor?.mergeCommit !== snapshot.mergeCommit || ["pending", "partial"].includes(snapshot.deployment?.state ?? "")) delete pr.deploymentAnchor;
  if (!pr.deploymentAnchor && snapshot.mergeCommit && deployed(pr, now)) pr.deploymentAnchor = { mergeCommit: snapshot.mergeCommit, at: snapshot.deployment!.observedAt };
}
