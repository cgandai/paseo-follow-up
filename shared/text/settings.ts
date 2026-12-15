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
  },
});
