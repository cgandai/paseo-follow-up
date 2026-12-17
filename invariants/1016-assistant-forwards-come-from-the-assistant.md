1016. **The Assistant's forwards come from the Assistant** (`assistant-forwards-come-from-the-assistant`). When the
   Assistant passes the developer's words to an agent (`send_to_agent`), Paseo gets the Assistant's own agent as the
   sender (`from` on the queue item, `sourceAgentId` on the send), so the agent's chat shows Paseo's "Sent by" bubble
   and never a bubble that reads as the developer typing there. The sender is always a real agent Paseo knows; Follow-up
   never writes Paseo's marker itself. The words still open with `From the developer via the Assistant:`, so the agent
   reads whose they are. Every reader classifies the delivery as `overseer-forward` in both shapes Paseo gives it (the
   marked message and the projected `agent_message` call, `forwardNote`), never as another agent, and it counts as the
   developer only through the ledger, which matches the projected call's id. A part with a sender is its own envelope.
   2026-12-17, the developer: "when agents receive messages from the assistant, make it look nice, at least like it
   looks when subagents send messages to the daddy agent". Guarded by `tests/assistant-forward-sender.test.ts`.
