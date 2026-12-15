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
    rerun: {
      label: ["Rerun failed checks",
        "Button and menu item: run a PR's failed CI checks again."],
      running: ["Rerunning…",
        "The same button while the request is going out."],
      done: ["Checks rerunning",
        "Shown in place of the button once the checks were asked to run again."],
      onPr: ["Rerun failed checks on {{pr}}",
        "Screen-reader label of the button. {{pr}} is the PR's reference, e.g. \"#12\"."],
    },
    checks: {
      optionalTag: [" · optional",
        "After a failing check's name in a PR's Checks list: the check isn't required to merge. Keep the leading space and dot."],
      inRepairs: ["In repairs",
        "Shown in place of the Add to repairs button once the failing check is in the next message to the main agent."],
      addToRepairs: ["Add to repairs",
        "Button beside a failing optional check: adds it to the repairs the main agent is asked to make."],
      addToRepairsLabel: ["Add {{check}} to the repairs for {{pr}}",
        "Screen-reader label of that button. {{check}} is the check's name, {{pr}} the PR's reference, e.g. \"#12\"."],
    },
  },
});
