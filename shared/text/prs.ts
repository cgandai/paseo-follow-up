/** Pull requests: the list, a PR's detail, review, controls, reviewers, stacks, shipping, PR stats (client/pr*.tsx, reviewers*.tsx, stacks.tsx, shipping.tsx, merge-button.tsx). */
import { texts } from "./define";

export default texts({
  prs: {
    draftMark: ["Draft",
      "Muted label beside the draft pull request icon, wherever a draft PR shows: its row on the Pull requests page, its page's header, the hover preview of a PR link, and the PR chip on a workspace row. GitHub's own word for a PR not ready for review."],
  },
});
