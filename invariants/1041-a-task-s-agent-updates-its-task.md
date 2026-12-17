1041. **A task's agent updates its task** (`a-task-s-agent-updates-its-task`). The agent named as a task's working agent
   (`workingAgentId`), or any agent it started at any depth, may update that one task's status, evidence, recheck and
   afterPrs through `update_obligation`, and a linked agent (invariant 977) may do the same for its linked task. Such
   an agent may never create, reassign or waive, and every one of its writes is audited on the task with the caller
   (`Obligation.audit`). A root agent keeps its usual path for its own workspace's tasks; every other tool keeps the
   root guard. Hand-offs link their task (`enable_task_links`) turns it off. 2026-12-17: agents named on a task
   couldn't update it, so every status change went through the root agent (12 of its 14 turns in one hour). Guarded by
   `tests/task-owner-writes.test.ts` ([docs/workspaces.md](docs/workspaces.md#tasks-obligations)).
