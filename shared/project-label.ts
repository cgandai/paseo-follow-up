/** What a workspace with no project shows where a project's name goes: Paseo's own words for it, in its sidebar. */
export const NO_PROJECT = "No project";
type Named = { projectId?: string | null; projectCustomName?: string | null; projectDisplayName?: string | null };
/**
 * A workspace's project as every list, group, filter and search shows it (`a-workspace-needs-no-project`): the
 * developer's name for it, else Paseo's, else "No project" when Paseo says it has none. Null only while unknown (a row
 * whose project hasn't been read), which groups under Other. One function for the client and the worker, so a filter
 * saved on one matches on the other.
 */
export const projectLabel = (w: Named): string | null => w.projectCustomName || w.projectDisplayName || (w.projectId === null ? NO_PROJECT : null);
