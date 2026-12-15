/** Follow-up's Settings screens (client/settings*.tsx, display.tsx and the screens Settings opens). */
import { texts } from "./define";

export default texts({
  settings: {
    language: {
      title: ["Language",
        "Settings section title (Settings → General)."],
      label: ["Show Follow-up in",
        "Settings row label for the language picker; the picked language completes the phrase."],
      hint: ["Changes only Follow-up's screens, not the rest of Paseo. Text not translated yet shows in English.",
        "Settings row hint under the language picker."],
      sameAsPaseo: ["Same as Paseo",
        "The picker's first choice: use whatever language the Paseo app is in."],
      sameAsPaseoNow: ["Same as Paseo ({{language}})",
        "The same choice when the app's language is known. {{language}} is that language in its own name, e.g. \"Français\"."],
    },
    toolPolicy: {
      all: ["Paseo's tool settings for {{provider}} turn plugin tools off, so agents on {{provider}} get none of Follow-up's tools (needs_you, Wait and the action tools). Turn Paseo tools on for {{provider}} in Paseo's provider settings to use them there.",
        "Settings → Agents note under the helper rows when Paseo gives a provider's agents no plugin tools. {{provider}} is a provider's name (\"Codex\"); needs_you and Wait are names, keep them."],
      one: ["Paseo's tool policy for {{provider}} blocks a Follow-up tool: {{tools}}, so agents on {{provider}} can't call it. Allow it in Paseo's provider settings for {{provider}}.",
        "Settings → Agents note when the developer's Paseo tool policy blocks one of Follow-up's tools for a provider. {{tools}} is the tool's name (follow_needs_you), keep it as is."],
      many: ["Paseo's tool policy for {{provider}} blocks {{count}} Follow-up tools: {{tools}}, so agents on {{provider}} can't call them. Allow them in Paseo's provider settings for {{provider}}.",
        "The same note for several tools. {{tools}} is a comma-separated list of tool names, keep them as is."],
    },
  },
});
