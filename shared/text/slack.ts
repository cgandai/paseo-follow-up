/** The Slack line's Settings section (client/slack-settings.tsx, docs/channels.md#slack). */
import { texts } from "./define";

export default texts(() => ({
  slack: {
    section: ["Slack", "Settings → Agents. Heading of the Slack line's section: talk to the Assistant in a Slack DM."],
    status: {
      off: ["Not connected", "The Slack line's status when no tokens are kept."],
      connected: ["Connected to {{team}}", "The Slack line's status once connected; {{team}} is the Slack workspace's name."],
      backoff: ["Reconnecting to {{team}} in {{seconds}} s: {{why}}", "The Slack line's status while the connection retries; {{seconds}} is the wait, {{why}} one of the reasons below, or Slack's own words for a reason Follow-up doesn't know."],
      retry: {
        ratelimited: ["Slack is limiting requests", "Why the Slack line is reconnecting: Slack asked it to slow down."],
        unavailable: ["Slack is having trouble", "Why the Slack line is reconnecting: Slack answered with a server error."],
        network: ["can't reach Slack", "Why the Slack line is reconnecting: no answer from Slack (network or timeout)."],
        closed: ["the connection closed", "Why the Slack line is reconnecting: the Socket Mode connection dropped."],
        noHello: ["Slack didn't open the connection", "Why the Slack line is reconnecting: the socket opened but Slack never said hello."],
      },
      unauthorized: ["Slack refused the tokens. Connect again with new ones.", "The Slack line's status when Slack says the tokens are revoked or wrong."],
      answers: ["Answers {{user}} only", "Under the status: the one Slack member id the line answers."],
      noUser: ["Set your member id below: until then nobody's messages are read.", "Under the status when no member id is set."],
      dropped_one: ["{{count}} message from someone else was ignored", "Under the status: messages from anyone but the developer, never read or answered."],
      dropped_other: ["{{count}} messages from others were ignored", "Under the status: messages from anyone but the developer, never read or answered."],
    },
    steps: {
      title: ["Set it up", "Heading over the setup steps, shown while the line isn't connected."],
      one: ["1. Create a Slack app from this manifest: api.slack.com/apps → Create New App → From a manifest. It can only read DMs sent to it.", "First step of the Slack setup, shown while the line is not connected."],
      two: ["2. Install it to your workspace. Under Basic Information → App-Level Tokens, make a token with the connections:write scope.", "Second step of the Slack setup, shown while the line is not connected."],
      three: ["3. Connect: the Assistant asks you for the app-level token (xapp-) and the Bot User OAuth Token (xoxb-) as secrets, so they never pass through a chat.", "Third step of the Slack setup, shown while the line is not connected."],
      manifest: ["App manifest", "Label of the box holding the Slack app manifest."],
      copy: ["Copy", "Button that copies the manifest or the DM link."],
      copied: ["Copied", "Toast after the manifest or the DM link was copied."],
      copyFailed: ["Couldn't copy", "Toast when the clipboard refused."],
    },
    connect: ["Connect with the Assistant", "Button: asks the Assistant to request the two tokens as secrets and connect the line."],
    connectHint: ["Answer the two secret rows in Needs you; the Assistant does the rest.", "Line under the Connect button, and the toast after pressing it."],
    askFailed: ["Couldn't ask the Assistant: {{why}}", "Toast when the ask failed."],
    user: ["Your member id", "Label of the field for the one Slack member the line answers."],
    userHint: ["In Slack: your profile, the ⋮ menu, Copy member ID. Only this member's DMs are read; everyone else is ignored.", "Hint under the member id field."],
    userPlaceholder: ["U0123ABCD", "Placeholder of the member id field: the shape of a Slack member id."],
    save: ["Save", "Button that saves the Slack member id field."],
    saveFailed: ["Couldn't save: {{why}}", "Toast when saving the member id failed."],
    dm: ["Open this DM", "Label of the row with the link that opens the DM with the app."],
    dmHint: ["Opens the DM in the Slack app. On Android, a home-screen shortcut app can take this link.", "Hint under the DM link."],
    disconnect: ["Disconnect", "Button that deletes the kept tokens and closes the connection."],
    disconnectHint: ["Deletes the kept tokens. Your member id stays.", "Hint beside Disconnect."],
    voice: ["Voice clips aren't transcribed yet: that needs the files:read scope, coming in an update. Text works now.", "Note at the end of the section."],
    readFailed: ["Couldn't read the Slack line: {{why}}", "Shown when the status read failed."],
  },
}));
