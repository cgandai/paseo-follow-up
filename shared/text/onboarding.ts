/** Setup, onboarding, updates and What's new (client/onboarding.tsx, setup-*.tsx, updates.tsx, release-notes.tsx). */
import { texts } from "./define";

export default texts({
  onboarding: {
    // The sidebar group in setup's In your sidebar page and Settings → In the sidebar (client/sidebar-rows.tsx SidebarSetup).
    sidebarSetup: {
      heading: ["Or make Follow-up the whole sidebar",
        "Heading of an optional step: use Follow-up's own view as Paseo's whole sidebar. \"Follow-up\" is the product's name and stays as it is."],
      what: ["Needs you and your workspaces in place of Paseo's workspace list.",
        "What that sidebar shows. \"Needs you\" is the name of Follow-up's list of agents waiting on the person; keep it as the UI names it elsewhere."],
      switchBack: ["Switch back any time in Paseo's Settings → Sidebar.",
        "Says the choice is undone in Paseo's own settings. \"Settings → Sidebar\" is Paseo's menu path; use Paseo's own names for it."],
      onlyPaseo: ["Only Paseo can switch it: in Paseo, pick",
        "On an older Paseo the plugin can't switch the sidebar. The menu path to pick (Settings → Sidebar → View → Follow-up: Needs you) follows, then a full stop."],
      use: ["Use Follow-up's view",
        "Button: makes Follow-up's view the whole sidebar on this device (Paseo 0.21 and later)."],
      failed: ["Paseo didn't switch. Pick it yourself:",
        "Shown when Paseo refused the switch. The menu path to pick follows, then a full stop."],
      done: ["Follow-up is your sidebar now.",
        "Shown after the button worked; followed by the line on switching back."],
    },
  },
});
