/** Follow-up's Settings screens (client/settings*.tsx, display.tsx and the screens Settings opens). */
import { texts } from "./define";

export default texts({
  settings: {
    sync: {
      title: ["Settings differ between hosts",
        "Title of the one-time card shown when two hosts with Follow-up were set up differently before their settings were kept the same (Settings and Home)."],
      waiting: ["Waiting for every host to be online to use your pick; nothing changes until then.",
        "The same card after a host was picked while another host is offline."],
      hide: ["Hide what differs",
        "Button on the card that folds the list of settings that differ."],
      show: ["See what differs ({{count}})",
        "Button on the card that opens the list of settings that differ. {{count}} is how many differ."],
      hideHint: ["Hides the list",
        "Screen-reader hint for the Hide what differs button."],
      showHint: ["Shows each setting and every host's value",
        "Screen-reader hint for the See what differs button."],
    },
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
