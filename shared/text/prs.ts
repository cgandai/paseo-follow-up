/** Pull requests: the list, a PR's detail, review, controls, reviewers, stacks, shipping, PR stats (client/pr*.tsx, reviewers*.tsx, stacks.tsx, shipping.tsx, merge-button.tsx). */
import { texts } from "./define";

export default texts({
  prs: {
    stack: {
      merged: ["{{count}} merged",
        "Pull requests page, a PR's Stack section: the one row that stands for a run of merged PRs in the stack, folded. Pressing it shows them. {{count}} is how many (always 2 or more)."],
      hideMerged: ["Hide {{count}} merged",
        "Pull requests page, a PR's Stack section: the same row once the merged PRs are shown; pressing it folds them back into one row. {{count}} is how many."],
      mergedLabel: ["{{count}} merged pull requests, folded. Show them",
        "Screen-reader name of the folded merged row in a PR's Stack section. {{count}} is how many merged PRs it stands for."],
      hideMergedLabel: ["Fold the {{count}} merged pull requests",
        "Screen-reader name of the merged row in a PR's Stack section while the merged PRs are shown. {{count}} is how many."],
    },
  },
});
