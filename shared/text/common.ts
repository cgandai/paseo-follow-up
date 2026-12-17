/** Words many surfaces share with one meaning (Cancel, Close, Undo, Retry, Previous, Next…). A word whose meaning differs by place gets its own key in that area instead. */
import { texts } from "./define";

export default texts(() => ({
  common: {
    pick: {
      search: ["Search",
        "Placeholder of the search field at the top of a long pick list (the Pull requests page's repository menu, Dispatch's project and model lists). Typing filters the list."],
      searchLabel: ["Search the list",
        "Screen-reader name of that search field."],
      none: ["Nothing matches “{{query}}”",
        "Under that search field when no row matches. {{query}} is what the developer typed."],
    },
    workspaceLabel: {
      tip: ["Workspace label: {{name}}. It describes this workspace, not one ask or pull request.",
        "Hover text (a long-press on phones) on a Paseo workspace label, shown as a dot and a name on a workspace's row on Home and in the workspace's header. {{name}} is the label's name (for example \"Deferred\"). Paseo doesn't say who set the label, so the text only says what kind of thing it is."],
      tipFrom: ["Workspace label: {{name}}, set by {{source}}. It describes this workspace, not one ask or pull request.",
        "The same hover text when Paseo says who set the label. {{name}} is the label's name; {{source}} is who set it (a plugin's name, or \"you\")."],
      spoken: ["Workspace labels: {{labels}}",
        "Screen-reader name of the labels in a workspace's header. {{labels}} is the labels' names, separated by commas."],
    },
    retry: ["Retry",
      "Button. Reads or sends again what just failed (a pull request that couldn't be read, its description)."],
    close: ["Close",
      "Hover, long-press and screen-reader name of an X button that closes a dialog or viewer."],
    clear: ["Clear",
      "Hover, long-press and screen-reader name of the X that empties a search or task field."],
    remove: ["Remove {{name}}",
      "Hover, long-press and screen-reader name of a small X that removes one item (an image, a reviewer, a term). {{name}} is the item's own name."],
  },
}));
