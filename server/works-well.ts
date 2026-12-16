import { WORKS_WELL, recommendedById, worksWellState, type WorksWellView } from "../shared/works-well";
import type { PluginRow } from "../shared/send-to-paseo";
import { cacheAge } from "../shared/cache-age";

/**
 * Works well with (`works-well-with-is-optional`, shared/works-well.ts): which recommended plugins Paseo has, and the
 * one-click Install. Reads the worker's shared plugin list (server/plugin-list.ts) only when setup's step, Settings or an
 * agent asks, never on a timer, and answers within REPLY_MS from a short cache. Install is Paseo's own plugin install
 * (what `paseo plugin install` runs), the same path Send to Paseo's Install takes.
 */

export const CACHE_MS = 10_000;
/** rpc-ack: a read that takes longer answers with what it knew (or unknown) and fills the cache when it lands. */
export const REPLY_MS = 300;

export type WorksWellDeps = {
  /** Paseo's plugin list; `fresh` goes to Paseo. Throws when the daemon can't be reached; null when it can't list. */
  listPlugins(fresh?: boolean): Promise<readonly PluginRow[] | null>;
  /** Installs a plugin source through Paseo, or null when this daemon can't. */
  install: ((source: string) => Promise<void>) | null;
  now?: () => number;
  log?: (line: string) => void;
};

export class WorksWell {
  private cached: { at: number; rows: readonly PluginRow[] | null } | null = null;
  private reading: Promise<readonly PluginRow[] | null> | null = null;
  private installing = new Map<string, Promise<void>>();
  private errors: Record<string, string> = {};
  /** An install finished: the next read goes to Paseo, not the shared list's cache. */
  private changed = false;
  constructor(private deps: WorksWellDeps) {}
  private now() { return (this.deps.now ?? Date.now)(); }

  private build(rows: readonly PluginRow[] | null): WorksWellView {
    return worksWellState({ rows, installing: new Set(this.installing.keys()), errors: this.errors, canInstall: !!this.deps.install, now: this.now() });
  }

  private read(fresh: boolean): Promise<readonly PluginRow[] | null> {
    return this.reading ??= this.deps.listPlugins(fresh || this.changed)
      .then(rows => { this.changed = false; return rows; }, () => null)
      .then(rows => { this.cached = { at: this.now(), rows }; return rows; })
      .finally(() => { this.reading = null; });
  }

  /** The view; `fresh` skips the cache (Check again). */
  async view(fresh = false): Promise<WorksWellView> {
    if (!fresh && !this.changed && this.cached && cacheAge(this.now(), this.cached.at) < CACHE_MS) return this.build(this.cached.rows);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"late">(resolve => { timer = setTimeout(() => resolve("late"), REPLY_MS); });
    const rows = await Promise.race([this.read(fresh), late]).finally(() => clearTimeout(timer));
    return this.build(rows === "late" ? this.cached?.rows ?? null : rows);
  }

  /**
   * One-click Install of a recommended plugin: only when it is known to be absent. Answers at once with `installing`;
   * the card's next read shows the result. A second click while one runs joins it.
   */
  async install(pluginId: string): Promise<WorksWellView> {
    const plugin = recommendedById(pluginId);
    if (!plugin) throw new Error(`${pluginId} isn't one Follow-up recommends. Recommended: ${WORKS_WELL.map(p => p.id).join(", ")}.`);
    const install = this.deps.install;
    if (!install) throw new Error(`This Paseo can't install plugins for Follow-up. Run ${plugin.command} on the computer running Paseo.`);
    if (!this.installing.has(plugin.id)) {
      const before = await this.view(true);
      if (before.plugins.find(p => p.id === plugin.id)?.state !== "absent") return before;
      delete this.errors[plugin.id];
      this.installing.set(plugin.id, install(plugin.source).then(
        () => { this.deps.log?.(`works-well: installed ${plugin.id}`); },
        (e: unknown) => { this.errors[plugin.id] = String((e as Error)?.message ?? e).slice(0, 200); this.deps.log?.(`works-well: install of ${plugin.id} failed: ${this.errors[plugin.id]}`); },
      ).finally(() => { this.installing.delete(plugin.id); this.cached = null; this.changed = true; }));
    }
    return this.build(this.cached?.rows ?? null);
  }

  /** Settles every running install (tests). */
  async settled(): Promise<void> { await Promise.all(this.installing.values()); }
}
