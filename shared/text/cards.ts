/** Cards and chat rows: card blocks, the card viewer, questions, created agent and workspace cards (client/card-*.tsx, questions.tsx, chat.tsx, created.tsx, timeline-card.tsx). */
import { texts } from "./define";

export default texts(() => ({
  cards: {
    prs: {
      openAll: ["Open all in Pull requests",
        "A card of pull requests in an agent's chat (an Assistant answer): the link that opens the Pull requests page."],
      count: ["{{count}} pull requests",
        "A card of pull requests in an agent's chat: the line under the card's title. {{count}} is how many PRs it lists (2 or more)."],
      countOne: ["1 pull request",
        "A card of pull requests in an agent's chat: the line under the card's title when it lists one PR."],
      reading: ["Reading…",
        "A card of pull requests in an agent's chat: shown beside the count until the Pull requests page's first read arrives."],
      requesting: ["Requesting…",
        "A card of pull requests in an agent's chat: a row's button while its Add reviewers request is on its way."],
      undo: ["Undo",
        "A card of pull requests in an agent's chat: the toast's button that takes back the reviewers just requested."],
    },
  },
}));
