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
    retry: ["Retry",
      "Button. Reads or sends again what just failed (a pull request that couldn't be read, its description)."],
  },
}));
