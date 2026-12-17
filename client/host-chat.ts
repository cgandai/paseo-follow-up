import * as ui from "@getpaseo/plugin/client/ui";
import type { ComponentType } from "react";

/**
 * Paseo's chat components a plugin may embed, read off `@getpaseo/plugin/client/ui` at call time (each is undefined in
 * an app older than it; the SDK this plugin builds against may predate them, so they are typed here).
 * - `<AgentChat>` (Paseo 0.20+): an agent's whole conversation as its tab shows it, other plugins' cards included.
 *   Follow-up mounts it only without its composer (the composer edits a draft of its own, `a-reply-draft-is-kept`).
 * - `<TimelineMessage>` (proposed upstream for #683): one assistant message drawn as the chat draws it. Where the host
 *   has it, the Chat section stays Follow-up's own (shared/foreign-fence.ts `chatBodyDrawer`).
 */
export type AgentChatProps = { agentId: string; hostId?: string; composer?: false | { controls?: "all" | "none"; placeholder?: string }; testID?: string };
const component = <P>(name: string): ComponentType<P> | null => {
  const c = (ui as unknown as Record<string, unknown>)[name];
  return typeof c === "function" || (typeof c === "object" && c !== null) ? c as ComponentType<P> : null;
};
export const hostAgentChat = () => component<AgentChatProps>("AgentChat");
export const hostHasTimelineMessage = () => !!component("TimelineMessage");
