876. **PR events go to the PR's owner** (`pr-events-go-to-the-pr-owner`). An open PR that exactly one of a workspace's
   coordinators also registered (the live main agent of another followed, awake workspace that owns one of its open
   handed-off tasks, one way) sends its repairs and `wait_for_checks` results to that coordinator, in its own workspace;
   the main agent's workspace sends none for it, and the main agent hears one roll-up line at its Stop hook when its
   coordinators' green or failing PRs change. Merges stay with the main agent, an ambiguous PR stays where it is, and
   Coordination tips off changes none of it: these are facts, not advice. 2026-12-15, question 1 of docs/coordination.md
   decided A: "a coordinator-owned PR's check results and repair requests go to the PR's owner (the coordinator/lead
   that started it), plus a one-line roll-up for the main agent". Guarded by `tests/pr-routing.test.ts`
   ([docs/workspaces.md](docs/workspaces.md#tasks-obligations)).
