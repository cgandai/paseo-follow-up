5. **Ownership comes from the daemon.** The caller is `context.agent.id` (native tools) or `PASEO_AGENT_ID` checked
   by the daemon (bridge), never a tool argument. Unknown parent membership grants no new scope. An agent
   whose parent is on another host (`paseo.parent-server-id` isn't this daemon's id, and Paseo has no such parent here)
   is a root of its local workspace. A parent found here decides by its workspace whatever that label says, so a local
   same-workspace subagent is never a root. A failed lookup grants nothing and takes no recorded role away. In a workspace that has a main agent, a
   launch from another host is a contributor: it takes over only when the main is archived or gone, not while it reads
   closed (`workspaceRootOrigin` in `server/workspace-agent.ts`, `tests/workspace-agent.test.ts`).
