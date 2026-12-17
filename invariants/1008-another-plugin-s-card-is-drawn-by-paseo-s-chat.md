1008. **Another plugin's card is drawn by Paseo's chat** (`another-plugin-s-card-is-drawn-by-paseo-s-chat`). A Chat
   section reply whose fenced block is in a language Follow-up has no meaning for (`hasForeignFence`,
   `shared/foreign-fence.ts`: any fence language outside `CODE_LANGS`) may be another plugin's card, which only Paseo's
   chat can draw. On a host with `<AgentChat>` and without `<TimelineMessage>`, the full Chat section then hands that
   agent's body to `<AgentChat composer={false}>` for the app session, in the same steady height, and reads nothing
   more itself (`chatBodyDrawer`). The peek stays text and the reply box stays Follow-up's. Follow-up never names or
   parses another plugin's fence format. A host with `<TimelineMessage>` keeps Follow-up's own body. 2026-12-17, issue
   #683 (an outside report): a chart card from another plugin showed as its fence source in the reply panel while
   Paseo's chat drew it. The measured cost (slower open, hook feedback shown) is in docs/client.md#chat-section.
   Guarded by `tests/chat-foreign-fence.test.ts`.
