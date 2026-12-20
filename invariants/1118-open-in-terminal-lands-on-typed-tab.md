1118. **Open in terminal lands on the tab it typed into** (`open-in-terminal-lands-on-typed-tab`). What Open in
   terminal types into is exactly the tab the developer lands on, checked by id after focusing, never assumed from a
   focus call that returned. After `focus`, `openInTerminal` (`shared/terminal-command.ts`) reads which tab Paseo's
   workspace layout has in front (`useWorkspaceLayout(...).get()`, `terminalInFront`: the focused tab is the
   `paseo/terminal` panel whose `terminalId` is the typed terminal's). While another tab is in front it brings the
   typed one forward itself (`front`: focused where it is, moved out of a hidden Explorer) and reads again, before the
   command is typed and once more after, so a late layout change can't move the developer off it. The card's line
   follows `typedClaim`: "Typed in the terminal. Press Enter there to run it." only for a confirmed landing; where the
   layout can't tell (another host's workspace, a Paseo without the layout API) it names the tab ("Typed in the terminal
   tab “npm run deploy”"); after a real miss it says the tab isn't in front and to open it. The line waits for the
   check, so it never claims a landing first. The app's terminal list is read for the workspace's own host only
   (`useTerminals({ hosts: [hostId] })`): unscoped, one host's terminal error threw, its boundary dropped the list, and
   every focus failed while the card claimed success. Other actions that put something somewhere and navigate hold to
   the same rule: Put in chat inserts only after Paseo's `composer.focus()` resolves (it rejects when the chat doesn't
   come on screen); Dispatch and the created cards only navigate and type nothing.
   2026-12-20, the developer: "I clicked open in terminal, it opened a terminal and pasted it there, but routed me to a
   different terminal tab, one that was open from before, so I just waited and waited and the text didn't apear in the
   terminal, then I found out it was in another tab". Guarded by `tests/open-in-terminal.test.ts` ("Open in terminal
   lands the developer on the tab it typed into…", "where the app can't say which tab is in front…", "the app's
   terminal list is read for the workspace's own host…"), the `open-in-terminal-lands-on-typed-tab` entry in
   `INVARIANTS` (`tests/status-invariants.test.ts`) and the `open-in-terminal-focus` scene, whose shots fail unless the
   selected tab is, by id, the terminal holding the command.
