/** Pull requests: the list, a PR's detail, review, controls, reviewers, stacks, shipping, PR stats (client/pr*.tsx, reviewers*.tsx, stacks.tsx, shipping.tsx, merge-button.tsx). */
import { texts } from "./define";

export default texts({
  prs: {
    steady: {
      "movedHint": ["The list just changed under the pointer. Nothing was done: click again.",
        "Pull requests page. Warning toast when a click landed on a row that had just moved (another PR may have been under the pointer), so the click was ignored."],
      "oneUpdate": ["1 update",
        "Pull requests page. Small pill over the top of the list while the pointer holds the list still: one PR's place changed in the latest read. Pressing it shows the new order."],
      "updates": ["{{count}} updates",
        "Pull requests page. Same pill, several PRs changed place. {{count}} is the number of PRs."],
      "showUpdates": ["Show {{updates}}",
        "Pull requests page. Screen-reader label of the updates pill. {{updates}} is the pill's words, such as \"3 updates\"."],
      "check": ["Check",
        "Pull requests page. Row button after a merge the forge never confirmed (it may have gone through): opens the PR to look. Replaces Retry there."],
      "notConfirmed": ["{{verb}} not confirmed: {{reason}}",
        "Pull requests page. Line under a row whose action the forge never confirmed. {{verb}} is the action (Merge), {{reason}} what the forge said."],
    },
  },
});
