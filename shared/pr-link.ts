/**
 * A PR link anywhere in Follow-up (invariants 461 `a-pr-link-previews-its-pr` and 462 `a-pr-link-opens-its-page`): what
 * a link names, where a press on it goes, and what the page shows while its read is out. Pure; client/pr-link.tsx draws it.
 */
import { forgeOf, graphiteUrl, prKeyOf, prOfUrl, prUrl } from "./forge";

export type PrLinkTarget = { key: string; repo: string; number: number; url: string };

/** The PR a link names (GitHub's and Graphite's PR pages, GitLab's merge requests), or null for any other link. */
export function prLinkOf(url: string | null | undefined): PrLinkTarget | null {
  if (!url) return null;
  const p = prOfUrl(url);
  return p ? { key: prKeyOf(p.repo, p.number), repo: p.repo, number: p.number, url } : null;
}

/** A press as the link sees it: the mouse button and the keys held (web; a phone's tap is button 0 with no keys). */
export type LinkPress = { button?: number; metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean };

/**
 * Where a press on a PR link goes. With the Pull requests feature on, a plain press opens the PR's page in the Pull
 * requests tab; Cmd/Ctrl/Shift-click and the middle button open the browser, as they would on any link; off, the
 * browser as before.
 */
export function linkPressGoes(press: LinkPress | null | undefined, prsOn: boolean): "page" | "browser" {
  if (!prsOn) return "browser";
  if (press && ((press.button ?? 0) !== 0 || press.metaKey || press.ctrlKey || press.shiftKey)) return "browser";
  return "page";
}

/** How long the page waits on its read before it offers the PR on its forge (the read keeps going). */
export const FALLBACK_MS = 3_000;

/**
 * Whether the page's loading body shows "Open on GitHub" (or Graphite) under its loading line: after FALLBACK_MS, or at
 * once when the read failed. Never once the read is in. It sits in the loading body's own reserved row, so showing it
 * moves nothing.
 */
export const fallbackShown = (o: { loaded: boolean; failed: boolean; waited: number }): boolean => !o.loaded && (o.failed || o.waited >= FALLBACK_MS);

/**
 * Where "Open on …" takes a PR: Graphite when that's how its workspace ships it (`viaGraphite`, the workspace's
 * workflow), or when the developer pressed a Graphite link; else its own forge's page. GitLab is always GitLab.
 */
export function browserTarget(t: { repo: string; number: number; url?: string | null }, workflow: "graphite" | "github" | null): { url: string; site: "GitHub" | "Graphite" | "GitLab" } {
  if (forgeOf(t.repo) === "gitlab") return { url: prUrl(t.repo, t.number), site: "GitLab" };
  const graphite = workflow === "graphite" || (workflow === null && !!t.url && /^https:\/\/app\.graphite\.(com|dev)\//.test(t.url));
  return graphite ? { url: graphiteUrl(t.repo, t.number), site: "Graphite" } : { url: prUrl(t.repo, t.number), site: "GitHub" };
}

/** The Pull requests screen's params for a PR opened from a link: the PR, and that it came from a link (Back's cue). */
export const PR_FROM_LINK = "link";
export const linkParams = (key: string, at: number): Record<string, string> => ({ item: key, from: PR_FROM_LINK, n: String(at) });
