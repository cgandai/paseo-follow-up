import { finished, type ArchiveOutcome, type FinishGit } from "../shared/finish";
import type { Workspace } from "../shared/model";

/**
 * Archive N (Home's Ready to archive header) and the agent tool `archive_finished`: one code path. For each workspace
 * the caller found ready to archive (Home's model, `readyToArchive`), it re-reads git right before the call (the
 * stored read may be ten minutes old), restores a `.mcp.json` that is the only change, and sends Paseo's own archive
 * request, never forced (`archive-never-forces`): Paseo refuses a worktree with uncommitted changes and the
 * workspace stays, with Paseo's reason. No agent is messaged or loaded (`archive-never-wakes`).
 */
export type ArchiveResult = { archivedAt?: string | null; error?: string | null; /** Paseo 0.22: why a non-forced archive was held back (a folder with files in it). */ warnings?: { message: string }[]; directoryLeftBehind?: { path: string; reason: string } | null };
export type FinishArchiveDeps = {
  /** A fresh git read of the workspace, stored when it changed (FinishGitReader.read). */
  readGit: (w: Workspace) => Promise<FinishGit>;
  /** `git checkout -- .mcp.json` in the workspace's checkout. */
  restoreMcp: (workspaceId: string) => Promise<boolean>;
  /** Paseo's archive request (`workspaces.archive`), never with force. */
  archive: (workspaceId: string) => Promise<ArchiveResult>;
};

export async function archiveFinished(workspaces: readonly Workspace[], titles: ReadonlyMap<string, string>, deps: FinishArchiveDeps): Promise<ArchiveOutcome[]> {
  const out: ArchiveOutcome[] = [];
  for (const w of workspaces) {
    const title = titles.get(w.id) ?? w.title;
    const done = (outcome: ArchiveOutcome["outcome"], line: string | null, leftBehind?: ArchiveOutcome["leftBehind"]) => out.push({ workspaceId: w.id, title, outcome, line, ...(leftBehind ? { leftBehind } : {}) });
    try {
      let git = await deps.readGit(w);
      if (git.mcpOnly) {
        await deps.restoreMcp(w.id);
        git = await deps.readGit(w);
      }
      // A declared Done is ready to archive on the agent's word; anything else must still be finished on this read.
      if (!w.completion) {
        const now = finished({ ...w, finishGit: git });
        if (!now.finished) { done("skipped", now.stay.line); continue; }
      }
      const r = await deps.archive(w.id);
      if (r.error || !r.archivedAt) { done("blocked", `Paseo refused: ${r.error ?? r.warnings?.[0]?.message ?? "not archived"}`); continue; }
      if (r.directoryLeftBehind) done("archived", `Folder left on disk: ${r.directoryLeftBehind.reason}`, r.directoryLeftBehind);
      else done("archived", null);
    } catch (error) {
      done("failed", error instanceof Error ? error.message : String(error));
    }
  }
  return out;
}
