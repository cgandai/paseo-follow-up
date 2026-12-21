import { homedir } from "node:os";
import { join } from "node:path";
import { serverIdFrom } from "./send-to-paseo";

// The worker serves one daemon. Avoid reading its identity on every discovery tick.
let fileServerId: string | null = null;
async function localServerId(): Promise<string | null> {
  const configured = process.env.PASEO_SERVER_ID?.trim();
  if (configured) return configured;
  return fileServerId ??= await serverIdFrom(process.env.PASEO_HOME ?? join(homedir(), ".paseo"))();
}

export type WorkspaceAgent = {
  id: string;
  workspaceId?: string | null;
  archivedAt?: string | null;
  labels: Record<string, string>;
  /** Paseo 0.16: a helper another plugin runs for itself. Never a root (server/background-agents.ts). */
  background?: boolean;
};

/** Parent labels record who launched an agent, including launches into another workspace. */
export async function isWorkspaceRoot(
  agent: WorkspaceAgent,
  findParent: (id: string) => Promise<WorkspaceAgent | null | undefined>,
): Promise<boolean> {
  if (!agent.workspaceId || agent.archivedAt || agent.background === true) return false;
  const parentId = agent.labels["paseo.parent-agent-id"];
  if (!parentId) return true;
  if (parentId === agent.id) return false;
  const parentServerId = agent.labels["paseo.parent-server-id"]?.trim();
  if (parentServerId) {
    const local = await localServerId();
    if (!local) return false;
    // Workspaces belong to a single daemon. A remote parent cannot share this workspace,
    // even if its agent id happens to match a local agent.
    if (parentServerId !== local) return true;
  }
  const parent = await findParent(parentId).catch(() => null);
  // Unknown parent membership does not grant a new ownership or tool scope.
  return !!parent && parent.id === parentId && !!parent.workspaceId && parent.workspaceId !== agent.workspaceId;
}
