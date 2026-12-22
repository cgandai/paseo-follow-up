/**
 * Invariant an-ask-carries-what-it-points-at: an item in Needs you carries what the developer needs, or a link that
 * opens it. This reads an ask's words for a pointer at something outside it ("the card above", "text in chat", "do
 * these renders look right?"). With nothing linked the call is refused with the way out; `links: []` says the words
 * mean something else (a question about how cards work is a fair question). Pure; the callers are ask_question,
 * needs_you and update_obligation's ask.
 */
export type ShownCard = { id: string; title: string; by?: string };
export type AskWords = { title?: string | null; question?: string | null; background?: string | null; big?: string | null; options?: readonly { label: string; consequence?: string | null }[] };

/** Words that nearly always mean a picture an agent made to be looked at. */
const PICTURE = "(?:renders?|mock-?ups?|mocks|screenshots?|screen ?shots?)";
/** Words for something shown that are just as often the product's own (a gift card, a Docker image, a landing page). */
const SHOWN = "(?:renders?|mock-?ups?|mocks?|screenshots?|screen ?shots?|cards?|images?|pictures?|photos?|diagrams?|charts?|previews?|videos?|recordings?)";
/** Something written that only the chat holds. */
const WRITTEN = "(?:texts?|drafts?|messages?|notes?|details|lists?|links?|steps|commands?|plans?|tables?|summary|wording|comparison|numbers|results|reasons|analysis|report|snippets?|values?|instructions)";
const SOON = "(?:\\s+[\\w'’-]+){0,2}?\\s+";
const END = "(?=\\s*(?:$|[.,;:?!)\\]\"”\\n]|(?:is|are|and|or|but|to|as|look|looks|show|shows|work|works|before|then|if)\\b))";
const I_MADE = "(?:that\\s+)?(?:I|we)(?:['’]ve|\\s+have)?\\s+(?:just\\s+)?(?:showed|shown|sent|made|posted|shared|wrote|written|drafted|drew|put|pasted|attached|listed)\\b";

const re = (s: string, flags = "i") => new RegExp(s, flags);
/** Tried on every field. */
const ALWAYS = [
  // "the card above", "both mockups attached", "render below", "(page below)"
  re(`\\b(?:the |this |these |those |both |my )?(?:${SHOWN}|page|table)(?:\\s+(?:is|are|shown|right|just))?\\s+(?:above|below|attached)\\b(?!\\s+(?:the|a|an|to|\\d))`),
  re(`\\b(?:attached|above|below)\\s+${SHOWN}\\b`),
  // "the card I showed you", "the message I wrote"
  re(`\\b(?:the|this|that|these|those|my)(?:\\s+[\\w'’-]+){0,2}?\\s+(?:${SHOWN}|${WRITTEN}|page)\\s+${I_MADE}`),
  re("\\b(?:as|like|what)\\s+(?:I|we)\\s+(?:showed|sent|posted|shared|wrote|described|listed|said)\\s+(?:you\\s+)?(?:above|earlier|before|in\\b)"),
  // "text in chat", "(in chat)", "see the chat", "in my last message"
  re(`\\b${WRITTEN}(?:\\s+(?:is|are|it|goes|posted|written|pasted|ready|right))*\\s+(?:in|from)\\s+(?:the |this |our |my )?chat\\b${END}`),
  re("(?:^|[(\\[:;.]\\s*|\\s[-–—]\\s*)(?:it's |it is |they're |all )?(?:in|see) (?:the |this |our |my )?chat\\b(?=\\s*(?:$|[).;\\]]))"),
  re("\\b(?:see|read|check|copy it from|copied from|as written in|as posted in|written in|pasted in|posted in) (?:it in )?(?:the |this |our |my )chat\\b"),
  re("\\b(?:in|from|see) my (?:last|previous|earlier|latest) (?:message|reply|comment|answer)\\b|\\bmy (?:message|reply|comment) above\\b"),
  // "see attached", "is attached."
  re("\\bsee (?:the )?attach(?:ed|ments?)\\b|\\((?:see )?attached\\)|\\b(?:is|are) attached(?:\\s+(?:here|above|below))?\\s*(?=$|[.,;:?!)])"),
  // "do these renders look right?", "which mockup", "on the left render"
  re(`\\b(?:these|those|both|this|which(?:\\s+of\\s+(?:the|these|those))?)(?:\\s+(?:two|three|four|new|dark|light|\\d+))?\\s+${PICTURE}\\b(?!\\s+(?:test|tests|job|jobs|tool|script|path|loop|time|step|library|server))`),
  re(`\\b(?:in|on|from|per|match|matches|like)\\s+(?:the|my)${SOON.replace("{0,2}?", "{0,1}?")}(?:mock-?ups?|renders?)\\b(?!\\s+(?:test|tests|job|jobs|tool|script|path|loop|time|step|function|phase|pass|tree|queue|thread|cost))`),
  // "Look at the picture", "(see the diagram)": an order to look, at the start of a clause
  re(`(?:^|[.!?:;(]\\s*|\\n|\\s[-–—]\\s*)(?:please\\s+)?(?:see|look at|have a look at)\\s+(?:the|this|these|those|both|my)${SOON}?\\s*${SHOWN}\\b`),
];
/** Only in the ask's own words, never an option's: there "above" may mean the option before it. */
const ABOVE = [
  re("(?<!same )\\b(?:shown|listed|described|mentioned|explained|laid out|pictured|see|written|posted|drafted|outlined)\\s+(?:right |just )?above\\b(?!\\s+(?:the|a|an|\\d))"),
  re(`\\b(?:the|this|these|those|my)(?:\\s+[\\w'’-]+){0,2}?\\s+${WRITTEN}\\s+(?:right |just )?above\\b${END}`),
];
/** A thing written below: a question's own background and options sit below it, so only with neither. */
const BELOW = re(`\\b(?:the|this|these|those|my)(?:\\s+[\\w'’-]+){0,2}?\\s+${WRITTEN}\\s+(?:right |just )?below\\b${END}`);
/** Read only where the workspace shows a card: without one, "this card" can only be the product's. */
const WITH_CARDS = [
  re("\\b(?:on|in|from|per) (?:this|that|my|the shown) card\\b"),
  re("\\bthe card (?:shows|lists|compares|says)\\b|\\bthe (?:options|variants|versions|designs|layouts) (?:on|in) the card\\b"),
  re(`\\b(?:the|that) card (?:earlier|before|from (?:earlier|before|yesterday|today))\\b`),
  re("\\b(?:the|look at the|from the) (?:screenshots?|pictures?|images?)\\s*(?=$|[?.!,;)])"),
];

/** The words that point at something outside the ask, or null. */
export function pointsOutside(ask: AskWords, cardsShown = false): string | null {
  const own = [ask.title, ask.question, ask.background, ask.big].filter((t): t is string => !!t?.trim());
  const options = (ask.options ?? []).flatMap(o => [o.label, o.consequence ?? ""]).filter(Boolean);
  const hit = (texts: readonly string[], rules: readonly RegExp[], ok: (text: string, at: number) => boolean = () => true) => {
    for (const text of texts) {
      // A page the words link themselves (URLs in an ask are clickable) is what they point at.
      if (/https?:\/\/\S/i.test(text)) continue;
      for (const rule of rules) { const m = rule.exec(text); if (m && ok(text, m.index)) return m[0].replace(/^[\s(\[:;.!?–—-]+/, "").replace(/\s+/g, " ").trim(); }
    }
    return null;
  };
  return hit([...own, ...options], ALWAYS)
    // "The list above" under a list in the same text points at itself.
    ?? hit(own, ABOVE, (text, at) => !/\n/.test(text.slice(0, at).trim()))
    ?? (!ask.background?.trim() && !options.length ? hit(own, [BELOW], (text, at) => !/\n\s*\S/.test(text.slice(at))) : null)
    ?? (cardsShown ? hit([...own, ...options], WITH_CARDS) : null);
}

/** The shown cards an ask names itself, by id or whole title: what it points at, with nothing to guess. */
export function namedCards(ask: AskWords, cards: readonly ShownCard[]): ShownCard[] {
  const said = [ask.title, ask.question, ask.background, ...(ask.options ?? []).flatMap(o => [o.label, o.consequence])].filter(Boolean).join("\n").toLowerCase();
  const has = (name: string) => {
    const n = name.trim().toLowerCase();
    if (n.length < 4) return false;
    for (let i = said.indexOf(n); i >= 0; i = said.indexOf(n, i + 1)) if (!/[\p{L}\p{N}-]/u.test(said[i - 1] ?? " ") && !/[\p{L}\p{N}-]/u.test(said[i + n.length] ?? " ")) return true;
    return false;
  };
  return cards.filter(c => has(c.title) || (/[-_\d]/.test(c.id) && has(c.id)));
}

/** The refusal: what the words point at, and each way out, ready to pass. */
export function pointsOutsideError(said: string, cards: readonly ShownCard[], agentId: string | null, canShow = true): string {
  const own = [...cards.filter(c => c.by === agentId), ...cards.filter(c => c.by !== agentId)];
  const first = own[0];
  return [
    `Not asked yet: "${said}" points at something this item doesn't carry, and the developer answers it in Needs you, without your chat.`,
    canShow && first ? `Link the card: links:[{label:"${first.title.replace(/"/g, "'")}", card:"${first.id}"}]. Shown now: ${own.map(c => `${c.id} "${c.title}"${c.by === agentId ? "" : " (another agent's)"}`).join(", ")}.` : null,
    canShow ? `${first ? "Something else, or a" : "A"} long text or picture: show_card it, then link that card; a file or page: links:[{label, path}] or [{label, url}]; short words: write them into the ask.`
      : "Write it into the ask, or link the page: links:[{label, url}].",
    "If the words mean something else, send the same call with links:[].",
  ].filter(Boolean).join(" ");
}

/** Marks the refusal, so a caller that teaches with an example call leaves it as it is. */
export const pointsRefusal = (error: unknown) => !!(error as { pointsOutside?: boolean } | null)?.pointsOutside;

/**
 * The links an ask goes out with. Given (even `[]`): as they are. Words that point nowhere: none. Words that name a
 * shown card: that card, linked for the agent. Else what the ask it replaces linked (`kept`), or a refusal.
 */
export function linksFor<L extends { card?: string; label?: string }>(ask: AskWords, given: readonly L[] | undefined, at: { cards: readonly ShownCard[]; agentId: string | null; kept?: readonly L[]; canShow?: boolean }): (L | { card: string; label?: string })[] {
  if (given) return [...given];
  const said = pointsOutside(ask, at.cards.length > 0);
  if (!said) return [];
  const named = namedCards(ask, at.cards).slice(0, 4);
  if (named.length) return named.map(c => ({ card: c.id }));
  const kept = (at.kept ?? []).filter(l => !l.card || at.cards.some(c => c.id === l.card));
  if (kept.length) return kept;
  throw Object.assign(new Error(pointsOutsideError(said, at.cards, at.agentId, at.canShow ?? true)), { pointsOutside: true as const });
}
