import { assistantRecord } from "../shared/model";
import type { ListWorkspace } from "../shared/list";
import type { Question } from "../shared/questions";

/**
 * The Assistant's open asks as the record Home's Needs you block reads (invariant 1150): its questions under the
 * reserved `assistant` key, from the Assistant's status (`asks`, pushed on the home feed). Null with none open.
 */
export function assistantAsksWorkspace(status: { agentId: string | null; asks?: readonly object[] } | null | undefined): ListWorkspace | null {
  // Parsed by the status RPC's schema on arrival (defaults filled in), so these are whole questions.
  const asks = (status?.asks ?? []) as readonly Question[];
  if (!asks.length || !status?.agentId) return null;
  return { ...assistantRecord(status.agentId, 0), questions: [...asks] } as unknown as ListWorkspace;
}
