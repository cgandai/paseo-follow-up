import type { PrsBlock } from "./cards";
import { parsePrKey, refOf } from "./forge";
import { reviewerLabel } from "./reviewers";
import { sectionAsks, type Inbox, type Outcome, type Row } from "./pr-inbox";

/**
 * A `prs` block as the chat draws it (docs/assistant-cards.md). Pure: the client hands it the Pull requests page's own
 * read (`buildInbox` over `follow.pr-inbox`) and the clicks in flight, and gets back every word and button.
 *
 * Invariant 503 (a-card-button-does-what-it-says): every label and scope here comes from the row itself (its reviewer
 * preset, the page's own refusals), never from the agent's text. The agent names keys and an action; the button reads
 * "Add Ana, Ben" because that is whom the row's click asks, the same `follow.pr-batch` run as the page's button.
 * Invariant 504 (a-card-draws-follow-up-objects-live): the block holds keys only, so each row says what is true now
 * (merged, asked elsewhere, checks finished) in its own place; nothing in the block is a copy of what was true then.
 */

export type PrsRowState =
  /** One click asks the row's people. */
  | "ask"
  /** Nobody to suggest: the button opens the PR on the Pull requests page, where the picker is. */
  | "pick"
  | "running" | "done" | "failed"
  /** Someone asked reviewers since the card was shown, not this card's click. */
  | "asked"
  | "merged"
  /** Not in the page's read any more (closed, or no longer the developer's). */
  | "gone"
  /** The page refuses Add reviewers here (no rights, a draft): the reason is the word. */
  | "cant";

export type PrsRowView = {
  key: string; ref: string; repo: string; title: string; url: string | null;
  state: PrsRowState;
  /** The line under the title: the live word, then checks and age as the page says them. */
  word: string; tone: "muted" | "success" | "warning" | "danger";
  /** The row's button, or null (done, merged, gone). `label` is the action's own words; `a11y` names the PR too. */
  button: { label: string; a11y: string; compact: string } | null;
  /** True when what the row says differs from what the agent saw: it says so in place (a thin edge). */
  changed: boolean;
};

export type PrsView = {
  groups: { repo: string; rows: PrsRowView[] }[];
  count: number;
  /** One button for every row that can still take the action, with their own people; null with fewer than two. */
  all: { label: string; compact: string; keys: string[] } | null;
  /** `more` as one quiet line by what those PRs wait on now ("+5 still running checks"); null without `more`. */
  more: string | null;
  /** Rows the page hasn't read yet: the block shows its keys with "Reading…" rather than a guess. */
  reading: boolean;
};

const first = (name: string) => name.split(/\s+/)[0] ?? name;
/** "Ana, Ben" / "Ana, Ben and Kai": the short form a button has room for; the a11y name keeps full names. */
export const shortNames = (names: readonly string[]) => names.length < 3 ? names.map(first).join(", ") : `${names.slice(0, -1).map(first).join(", ")} and ${first(names.at(-1)!)}`;
const full = (names: readonly string[]) => names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
const people = (row: Row) => row.preset?.reviewers.map(reviewerLabel) ?? [];
const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

function checksLine(row: Row): string {
  const ck = row.pr.checks;
  return ck.state === "passed" ? "checks passed" : ck.state === "running" ? "checks running" : ck.state === "failed" ? `${ck.failed} check${ck.failed === 1 ? "" : "s"} failed` : "no checks";
}

/** One row, live. `outcome`: this card's own click (or the page's, the same record), if any. */
export function prsRow(key: string, inbox: Inbox | null, outcome: Outcome | undefined): PrsRowView {
  const parsed = parsePrKey(key);
  const repo = parsed?.repo ?? ""; const ref = parsed ? refOf(parsed.repo, parsed.number) : key;
  const row = inbox?.rows.get(key);
  if (!row) return { key, ref, repo, title: key, url: null, state: "gone", word: inbox ? "No longer open" : "Reading…", tone: "muted", button: null, changed: !!inbox };
  const p = row.pr; const base = { key, ref, repo, title: p.title, url: p.url };
  const names = people(row);
  const ask = names.length ? { label: `Add ${shortNames(names)}`, compact: `Add ${shortNames(names)}`, a11y: `Ask ${full(names)} to review ${ref}` } : null;
  if (p.state === "MERGED") return { ...base, state: "merged", word: "Merged", tone: "muted", button: null, changed: true };
  if (outcome?.action === "add_reviewers") {
    if (outcome.phase === "running") return { ...base, state: "running", word: "Requesting…", tone: "muted", button: null, changed: false };
    if (outcome.phase === "done") return { ...base, state: "done", word: names.length ? `Requested ${shortNames(names)}` : "Requested", tone: "success", button: null, changed: false };
    return { ...base, state: "failed", word: `Not requested: ${outcome.reason ?? "try again"}`, tone: "warning", button: ask ? { ...ask, label: "Retry", compact: "Retry" } : null, changed: false };
  }
  // Reviewers asked by someone else since (the page, GitHub, another agent): who, in place, and no button.
  if (p.reviewers.length) return { ...base, state: "asked", word: `${full(p.reviewers.map(r => r.name ?? r.login).map(first))} asked`, tone: "muted", button: null, changed: true };
  const tail = `${checksLine(row)}`;
  if (row.section !== "noreviewers") return { ...base, state: "cant", word: row.word.text || tail, tone: "muted", button: null, changed: true };
  if (!row.preset) return { ...base, state: "pick", word: `Nobody to suggest yet · ${tail}`, tone: "muted", button: { label: "Pick reviewers…", compact: "Pick…", a11y: `Pick reviewers for ${ref} on the Pull requests page` }, changed: false };
  return { ...base, state: "ask", word: tail, tone: p.checks.state === "failed" ? "danger" : "muted", button: ask, changed: false };
}

/** The whole block, live: rows grouped by repository in the agent's order, the one button, the quiet line. */
export function prsView(block: Pick<PrsBlock, "keys" | "more" | "all">, inbox: Inbox | null, outcomes: Readonly<Record<string, Outcome>>): PrsView {
  const rows = block.keys.map(k => prsRow(k, inbox, outcomes[k]));
  const groups: PrsView["groups"] = [];
  for (const r of rows) { const g = groups.find(x => x.repo === r.repo); if (g) g.rows.push(r); else groups.push({ repo: r.repo, rows: [r] }); }
  // The one button asks exactly what each row's own button would (sectionAsks: the page's No reviewers yet card).
  const askable = inbox ? sectionAsks({ rows: rows.filter(r => r.state === "ask").map(r => inbox.rows.get(r.key)!).filter(Boolean) }) : [];
  let all: PrsView["all"] = null;
  if (block.all === "add_reviewers" && askable.length > 1 && inbox) {
    const lists = askable.map(k => people(inbox.rows.get(k)!));
    const same = lists.every(l => sameList(l, lists[0]!));
    all = same ? { label: `Add ${shortNames(lists[0]!)} to all ${askable.length}`, compact: `Add to all ${askable.length}`, keys: askable }
      : { label: `Add reviewers to all ${askable.length}`, compact: `Add to all ${askable.length}`, keys: askable };
  }
  return { groups, count: rows.length, all, more: inbox && block.more?.length ? moreLine(block.more, inbox) : null, reading: !inbox };
}

/** `more` by what each waits on now: "+5 still running checks", "+5: 3 running checks, 2 ready". */
export function moreLine(keys: readonly string[], inbox: Inbox): string | null {
  const live = keys.map(k => inbox.rows.get(k)).filter((r): r is Row => !!r && r.pr.state === "OPEN" && !r.pr.reviewers.length);
  if (!live.length) return null;
  const running = live.filter(r => r.pr.checks.state === "running").length;
  const failed = live.filter(r => r.pr.checks.state === "failed").length;
  const ready = live.length - running - failed;
  if (running === live.length) return `+${live.length} still running checks`;
  const parts = [running && `${running} running checks`, failed && `${failed} with failed checks`, ready && `${ready} ready`].filter(Boolean);
  return `+${live.length}: ${parts.join(", ")}`;
}

/** What the agent reads back about its card (show_card {id}, and the next turn's note): the clicks and what changed. */
export function prsReadBack(view: PrsView): string[] {
  const out: string[] = [];
  for (const g of view.groups) for (const r of g.rows) if (r.state !== "ask" && r.state !== "pick") out.push(`${g.repo}${r.ref}: ${r.word}`);
  return out;
}

/** One press on an Assistant card (`follow.pr-batch` with `card`), kept until the Assistant's next turn reads it. */
export type CardClick = { card: string; at: string; action: string; keys: string[]; reviewers?: string[]; results: { key: string; state: string; result: string }[] };
/** At most this many presses wait for the next turn; the oldest go first. */
export const CARD_CLICKS_MAX = 20;
const ACTION_WORDS: Record<string, string> = { add_reviewers: "Add", remove_reviewers: "Undo (remove)" };

/**
 * The next turn's line for one press: `card prs-ready: the developer pressed Add Ana, Ben on acme/api#2241 (done),
 * acme/web#412 (failed: no rights)`. Built from the press and its replies only, never from the agent's own text.
 */
export function clickLine(c: CardClick): string {
  const who = c.reviewers?.length ? ` ${c.reviewers.join(", ")}` : "";
  const verb = `${ACTION_WORDS[c.action] ?? c.action}${who}`;
  const each = c.keys.slice(0, 8).map(k => {
    const r = c.results.find(x => x.key === k);
    const word = !r ? "no reply" : r.state === "failed" || r.state === "refused" ? `${r.state}: ${r.result.slice(0, 80)}` : r.state;
    return `${k} (${word})`;
  });
  const rest = c.keys.length > 8 ? ` and ${c.keys.length - 8} more` : "";
  return `card ${c.card}: the developer pressed ${verb} on ${each.join(", ")}${rest}`;
}
