// Audit-only helper: what a surface's steps change on the server, put back before every surface pass, so each pass
// starts with the prerequisites its steps need (a workspace still followed, its title, its Auto-send, its Important mark).

/** The kept fields of each workspace a surface lists in `keep` (seeded keys), read once before any pass. */
export async function snapshotWorkspaces(call, seeded, keys) {
  const out = {};
  for (const key of new Set(keys)) {
    const id = seeded.workspaces.find(w => w.key === key)?.workspaceId;
    if (!id) throw new Error(`snappy keep: no seeded workspace "${key}"`);
    const { workspace: w } = await call("follow.get", { workspaceId: id });
    if (!w) throw new Error(`snappy keep: workspace "${key}" isn't followed before the audit`);
    out[key] = { id, title: w.title, tracking: !!w.enable_tracking, autoSends: !!w.enable_auto_sends, important: !!w.important };
  }
  return out;
}

/** Writes back what differs from the snapshot; returns what it put back (empty when nothing changed). */
export async function restoreWorkspaces(call, snapshot, keys) {
  const put = [];
  for (const key of new Set(keys)) {
    const s = snapshot[key]; if (!s) continue;
    const { workspace: w } = await call("follow.get", { workspaceId: s.id });
    if (s.tracking && !w?.enable_tracking) { await call("follow.set-follow-settings", { workspace: { workspaceId: s.id, follow: true } }); put.push(`${key}: followed`); }
    const now = w ?? (await call("follow.get", { workspaceId: s.id })).workspace;
    if (now && now.title !== s.title) { await call("follow.rename-workspace", { workspaceId: s.id, title: s.title }); put.push(`${key}: title`); }
    if (now && !!now.enable_auto_sends !== s.autoSends) { await call("follow.control", { workspaceId: s.id, enable_auto_sends: s.autoSends }); put.push(`${key}: Auto-send`); }
    if (now && !!now.important !== s.important) { await call("follow.control", { workspaceId: s.id, important: s.important }); put.push(`${key}: important`); }
  }
  return put;
}
