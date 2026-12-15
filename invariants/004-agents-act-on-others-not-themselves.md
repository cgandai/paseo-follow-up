4. **Agents act on others, not themselves.** An agent can't sign itself off, answer its own question through
   `answer_question`, or act on its own brief, except recording that the developer's chat message answered it
   (`record_answer` id `"card"`, invariant 280). Goal, tasks, questions and Done belong to the main agent.
   Contributors get `workspace_status`, `workspace_now`, `register_pr`, `sync_workspace`, `show_card` (their cards say who wrote them), `link_item`, `unlink_item`, `wait_for_checks`,
   `context_reply` (only for questions asked of them) and `make_main_agent` (under its claim rules), plus `report_issue` (it changes nothing in Follow-up), and nothing else. `report_send` refuses to send a
   report to the calling agent itself.
