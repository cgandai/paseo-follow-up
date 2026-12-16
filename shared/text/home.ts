/** Home: its chrome, the list, search, the brief and Catch up (client/home*.tsx, brief*.tsx, catch-up.tsx). */
import { texts } from "./define";

export default texts(() => ({
  home: {
    assistant: {
      "onHost": ["on {{host}}",
        "The Assistant panel's header, beside the title \"Assistant\", with Follow-up on two hosts or more. {{host}} is the name of the host the one Assistant runs on (for example \"dev-box\"); the model it runs on follows after a dot."],
    },
    quota: {
      resets: ["Waiting for provider quota · resets {{time}}", "Home, a row under Waiting on others: the agent's last turn stopped at its provider's usage limit (Claude, Codex). {{time}} is when the limit resets, a clock time, with a weekday when it isn't today."],
      unknown: ["Waiting for provider quota · reset time unknown", "Home, a row under Waiting on others: the agent's last turn stopped at its provider's usage limit, and Follow-up can't tell when the limit resets."],
      reset: ["Provider quota reset at {{time}} · send a message to continue", "Home, a row under Waiting on others: the usage limit that stopped the agent has reset ({{time}}, a clock time); the agent continues once the developer sends it a message."],
      hint: ["Smart Session's Pause at the limit pauses agents before the window runs out and continues them after the reset.", "Home, a quiet line under a provider-quota row when Smart Session's Session Guard isn't protecting that agent. 'Smart Session' is another plugin's name and 'Pause at the limit' its setting's name: keep both as they are."],
      hintSettings: ["Settings → Plugins → Smart Session → Session Guard", "Home, after the Smart Session line: where its setting is in Paseo's Settings, as Paseo names each step. Smart Session is installed but not protecting this agent."],
      hintReadme: ["About Smart Session", "Home, a link after the Smart Session line when that plugin isn't installed: opens its page on GitHub."],
    },
  },
}));
