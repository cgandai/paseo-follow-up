import { join } from "node:path";
import { z } from "zod";
import { JsonFileStore } from "./json-file-store";
import { withGithub } from "./github-usage";
import {
  DECISION, DECISIONS_KEPT, TRIAGE_PAGE, canUndo, decisionRecordSchema,
  type Decision, type DecisionRecord, type TriageIssue, type TriageView,
} from "../shared/issue-triage";

/**
 * Issue triage's worker side (docs/prs.md#issues): one repository's open, unassigned issues, read with one GitHub
 * search as the first signed-in account that can see the repository, and the decisions made on them, kept in
 * issue-triage.json (the newest DECISIONS_KEPT per repository) so Decided today and Undo survive a reload.
 *
 * Reads only while the Issues view is on screen (the page asks); nothing reads in the background.
 */
type Node = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export type TriageDeps = {
  dir: string;
  api: { accounts(): Promise<string[]>; graphqlAs?(account: string | null, query: string, variables: Record<string, unknown>): Promise<Node> };
  /** Repositories the picker offers: the Pull requests page's and the tracked workspaces'. */
  repos(): Promise<string[]>;
  /** A live workspace already on an issue (`owner/name#12`), for Hand to an agent. */
  workspaceOf?(issueKey: string): Promise<{ id: string; title: string } | null>;
  now?: () => number;
};

const fileSchema = z.object({ decisions: z.array(z.lazy(() => decisionRecordSchema)) });
type TriageFile = z.infer<typeof fileSchema>;

export const ISSUES_QUERY = `query IssueTriage($q: String!, $first: Int!) {
  viewer { login }
  search(query: $q, type: ISSUE, first: $first) {
    issueCount
    nodes { ... on Issue { id number title url body createdAt updatedAt author { login }
      labels(first: 6) { nodes { name color } } comments { totalCount } reactions { totalCount } } }
  }
}`;
export const ISSUE_ID_QUERY = `query IssueId($owner: String!, $name: String!, $number: Int!) {
  viewer { id login }
  repository(owner: $owner, name: $name) { issue(number: $number) { id state } }
}`;
const CLOSE = `mutation CloseIssue($id: ID!, $reason: IssueClosedStateReason!, $dup: ID) {
  closeIssue(input: { issueId: $id, stateReason: $reason, duplicateIssueId: $dup }) { issue { number state } }
}`;
const REOPEN = `mutation ReopenIssue($id: ID!) { reopenIssue(input: { issueId: $id }) { issue { number state } } }`;
const ASSIGN = `mutation Assign($id: ID!, $who: [ID!]!) { addAssigneesToAssignable(input: { assignableId: $id, assigneeIds: $who }) { clientMutationId } }`;
const UNASSIGN = `mutation Unassign($id: ID!, $who: [ID!]!) { removeAssigneesFromAssignable(input: { assignableId: $id, assigneeIds: $who }) { clientMutationId } }`;

export const searchWords = (repo: string) => `repo:${repo} is:issue is:open no:assignee sort:created-desc`;

export function parseIssue(n: Node): TriageIssue | null {
  if (!n || typeof n.number !== "number" || typeof n.title !== "string") return null;
  const t = (s: unknown) => { const v = Date.parse(String(s)); return Number.isFinite(v) ? v : 0; };
  return {
    number: n.number, title: n.title.slice(0, 300), url: String(n.url ?? ""), author: n.author?.login ?? null,
    createdAt: t(n.createdAt), updatedAt: t(n.updatedAt),
    labels: (n.labels?.nodes ?? []).filter((l: Node) => typeof l?.name === "string").map((l: Node) => ({ name: String(l.name).slice(0, 60), color: /^[0-9a-f]{6}$/i.test(l.color ?? "") ? l.color : "888888" })),
    comments: n.comments?.totalCount ?? 0, reactions: n.reactions?.totalCount ?? 0, body: String(n.body ?? "").slice(0, 20_000),
  };
}

export class IssueTriage {
  private store: JsonFileStore<TriageFile>;
  private cache = new Map<string, { at: number; queue: TriageIssue[]; total: number; account: string | null }>();
  constructor(private d: TriageDeps) {
    this.store = new JsonFileStore({ path: join(d.dir, "issue-triage.json"), schema: fileSchema as z.ZodType<TriageFile>, empty: () => ({ decisions: [] }) });
  }
  private now() { return this.d.now?.() ?? Date.now(); }

  /** The view for one repository; `fresh` reads GitHub even when the last read is recent. */
  async read(repo: string | null, fresh = false): Promise<TriageView> {
    const repos = await this.d.repos().catch((): string[] => []);
    const shown = repo ?? repos[0] ?? null;
    if (!shown) return { repo: null, repos, queue: [], decided: [], at: null, reading: false, error: null, total: null };
    let error: string | null = null;
    let hit = this.cache.get(shown);
    if (fresh || !hit || this.now() - hit.at > 60_000) {
      try { hit = await this.search(shown); this.cache.set(shown, hit); } catch (e) { error = e instanceof Error ? e.message : String(e); }
    }
    const decided = await this.decided(shown);
    const out = new Set(decided.filter(r => !r.undone && r.state !== "failed" && r.decision !== "agent").map(r => r.number));
    const queue = await Promise.all((hit?.queue ?? []).filter(i => !out.has(i.number))
      .map(async i => ({ ...i, workspace: await this.d.workspaceOf?.(`${shown}#${i.number}`).catch(() => null) ?? null })));
    return { repo: shown, repos: repos.includes(shown) ? repos : [shown, ...repos], queue, decided, at: hit?.at ?? null, reading: false, error, total: hit?.total ?? null };
  }

  private async search(repo: string) {
    if (!this.d.api.graphqlAs) throw new Error("GitHub isn't available here.");
    const accounts = await this.d.api.accounts();
    let last: unknown = null;
    for (const account of accounts.length ? accounts : [null]) {
      try {
        const r = await withGithub({ path: "issue-triage" }, () => this.d.api.graphqlAs!(account, ISSUES_QUERY, { q: searchWords(repo), first: TRIAGE_PAGE }));
        const nodes: Node[] = r?.data?.search?.nodes ?? [];
        return { at: this.now(), queue: nodes.map(parseIssue).filter((i): i is TriageIssue => !!i), total: r?.data?.search?.issueCount ?? nodes.length, account };
      } catch (e) { last = e; }
    }
    throw last ?? new Error("No GitHub account could read this repository.");
  }

  /** Today's decisions in a repository (and older ones Undo still covers), newest first. */
  async decided(repo: string): Promise<DecisionRecord[]> {
    const day = new Date(this.now()); day.setHours(0, 0, 0, 0);
    const from = Math.min(day.getTime(), this.now() - 10 * 60_000);
    return (await this.store.read()).decisions.filter(r => r.repo === repo && r.at >= from).sort((a, b) => b.at - a.at);
  }

  /**
   * Runs one decision. GitHub's write first (assign, or close with its reason), then the record. A hand-off records
   * only: the page starts the workspace through Dispatch, and the record keeps its id. Refuses what GitHub would.
   */
  async decide(input: { repo: string; number: number; decision: Decision; duplicateOf?: number; workspaceId?: string; by: "developer" | "agent" }): Promise<DecisionRecord> {
    const spec = DECISION[input.decision];
    if (spec.needs === "issue" && !input.duplicateOf) throw new Error("Say which issue it duplicates.");
    if (input.duplicateOf === input.number) throw new Error("An issue can't duplicate itself.");
    const issue = this.cache.get(input.repo)?.queue.find(i => i.number === input.number);
    const rec: DecisionRecord = { repo: input.repo, number: input.number, title: issue?.title ?? `#${input.number}`, decision: input.decision, at: this.now(), by: input.by,
      ...(input.duplicateOf ? { duplicateOf: input.duplicateOf } : {}), ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}), state: "done" };
    if (spec.forge.kind !== "none") {
      const ids = await this.ids(input.repo, input.number, input.duplicateOf);
      if (spec.forge.kind === "assign") await this.write(input.repo, ASSIGN, { id: ids.issue, who: [ids.viewer] });
      else await this.write(input.repo, CLOSE, { id: ids.issue, reason: spec.forge.reason, dup: ids.dup ?? null });
    }
    await this.store.mutate(f => { f.decisions.unshift(rec); f.decisions.splice(DECISIONS_KEPT * 10); });
    return rec;
  }

  /** Undo: reopen, unassign, or (a hand-off) put the issue back in the queue. Only inside the window. */
  async undo(input: { repo: string; number: number }): Promise<DecisionRecord> {
    const rec = (await this.decided(input.repo)).find(r => r.number === input.number && !r.undone);
    if (!rec) throw new Error(`Nothing to undo on #${input.number}.`);
    if (!canUndo(rec, this.now())) throw new Error("Undo is no longer offered on this one.");
    const spec = DECISION[rec.decision];
    if (spec.undo !== "none") {
      const ids = await this.ids(input.repo, input.number);
      if (spec.undo === "reopen") await this.write(input.repo, REOPEN, { id: ids.issue });
      else await this.write(input.repo, UNASSIGN, { id: ids.issue, who: [ids.viewer] });
    }
    const at = this.now();
    await this.store.mutate(f => { const r = f.decisions.find(x => x.repo === rec.repo && x.number === rec.number && x.at === rec.at); if (r) r.undone = at; });
    return { ...rec, undone: at };
  }

  private account(repo: string) { return this.cache.get(repo)?.account ?? null; }
  private async ids(repo: string, number: number, dup?: number) {
    const [owner, name] = repo.split("/");
    const q = (n: number) => withGithub({ path: "issue-triage" }, () => this.d.api.graphqlAs!(this.account(repo), ISSUE_ID_QUERY, { owner, name, number: n }));
    const r = await q(number);
    const issue = r?.data?.repository?.issue?.id; const viewer = r?.data?.viewer?.id;
    if (!issue) throw new Error(`GitHub has no issue #${number} in ${repo}.`);
    let dupId: string | undefined;
    if (dup) { dupId = (await q(dup))?.data?.repository?.issue?.id; if (!dupId) throw new Error(`GitHub has no issue #${dup} in ${repo}.`); }
    return { issue: String(issue), viewer: String(viewer ?? ""), dup: dupId };
  }
  private async write(repo: string, query: string, variables: Record<string, unknown>) {
    const r = await withGithub({ path: "issue-triage" }, () => this.d.api.graphqlAs!(this.account(repo), query, variables));
    if (r?.errors?.length) throw new Error(String(r.errors[0]?.message ?? "GitHub refused it."));
    return r;
  }
}
