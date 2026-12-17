import * as ui from "@getpaseo/plugin/client/ui";
import { createContext, useContext, type ComponentType } from "react";

/**
 * Paseo's chat components a plugin may embed, read off `@getpaseo/plugin/client/ui` at call time (each is undefined in
 * an app older than it; the SDK this plugin builds against may predate them, so they are typed here).
 * - `<AgentChat>` (Paseo 0.20+): an agent's whole conversation as its tab shows it, other plugins' cards included.
 *   Follow-up mounts it only without its composer (the composer edits a draft of its own, `a-reply-draft-is-kept`).
 */
export type AgentChatProps = { agentId: string; hostId?: string; composer?: false | { controls?: "all" | "none"; placeholder?: string }; testID?: string };
const component = <P>(name: string): ComponentType<P> | null => {
  const c = (ui as unknown as Record<string, unknown>)[name];
  return typeof c === "function" || (typeof c === "object" && c !== null) ? c as ComponentType<P> : null;
};
export const hostAgentChat = () => component<AgentChatProps>("AgentChat");

/**
 * True inside the Chat section's embedded `<AgentChat>` (#683). Follow-up's turn-end card ("Finished · …") says what
 * the workspace view already shows and sits under the reply, so at the section's height it would fill the view as it
 * opens; its renderer draws nothing here, as Follow-up's own body leaves it out.
 */
export const InChatSection = createContext(false);
export const useInChatSection = () => useContext(InChatSection);
