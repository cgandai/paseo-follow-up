1001. **An ask to run a command shows the command** (`ask-to-run-shows-the-command`). An agent that needs the
   developer to run a command passes it as a field, never prose: `needs_you` kind=action `command`, or
   `update_obligation` status=blocked with an action ask and `command` (which makes it need=action; kept like `need`
   across blocked updates, `""` clears it, a new ask or leaving blocked drops it). It is one line: a newline, a control
   character or over 500 characters is refused at the tool with what to send instead (`&&` or a script path), never
   joined or cut (`shared/terminal-command.ts`). An older agent's single one-line ```` ```sh ```` block in an action's
   `context` becomes the command. Every surface that shows the ask (Home, the side panel, the pill above the composer,
   the chat card, phones) draws it through one row, `CommandRow` (`client/command-row.tsx`, from the brief's body and
   the question body): the command verbatim on one monospace line, Copy, and Open in terminal, which creates a terminal
   tab in that workspace on the host that owns it, writes the command as literal text, and focuses the tab through the
   app (a `TerminalRef` naming that host). It never sends a newline or Enter: the developer reads it and runs it. Where
   the app can't create or focus a terminal (Paseo before 0.21's plugin terminals), the button is hidden and Copy stays.
   Agent parity: the button calls no Follow-up RPC and changes nothing Follow-up keeps; an agent reads the command back
   from the brief or the task, and opens a terminal with Paseo's own `create_terminal` and `send_terminal_keys` tools.
   2026-12-17, the developer: "Is there a way for follow up to display a button that takes the user straight to the
   terminal tab with the command or something? A lot of the time agents ask the user to run a command (that they
   can't), and I want an easier way for that in follow-up". Guarded by `tests/open-in-terminal.test.ts` and
   `tests/copyable-commands.test.ts`.
