import { Component, createElement, useCallback, useSyncExternalStore, type ReactNode } from "react";

/**
 * Inline decorators: other plugins draw nodes in place of words in the text Follow-up shows (agent replies, questions,
 * cards, briefs). The first user is gh-refs, which draws `#123` issue and PR mentions and Paseo `ws:` / `agent:`
 * tokens as pills, the way it does in Paseo's own chat timeline.
 *
 * Paseo 0.20 has no call for one plugin to reach into another's screen, so the registry lives on `globalThis` under
 * `Symbol.for(INLINE_DECORATORS_KEY)`. Either plugin may load first, so both create it the same way: a plain object
 * `{ decorators: Map<id, decorator>, version: number, listeners: Set<() => void> }`. A decorator registers by setting
 * its id in `decorators`, bumping `version` and calling every listener; it does the same when its own data changes
 * (titles loaded, for example), so text already on screen is decorated again.
 *
 * A decorator's nodes render inside Follow-up's tree, so they get Follow-up's plugin context: a decorator that calls
 * its own server must use its `client.rpc`, not `useRpc`.
 */
export const INLINE_DECORATORS_KEY = "paseo.inline-decorators/v1";

/**
 * Where the text sits. `workspaceId`: the workspace the surface shows, when it shows one. `colors`: the theme's colours
 * (Paseo's theme.colors) where the text is drawn with them, else null and a decorator picks colours that read on both.
 */
export type InlineScope = { workspaceId: string | null; colors: Readonly<Record<string, string>> | null };

/**
 * One piece of decorated text: words Follow-up draws as usual (links included), or a node drawn in place of `text`.
 * `node` may be a function of `fallback`, `text` as Follow-up would draw it (a tracked PR's link, say): a decorator that
 * can't draw yet (still loading, nothing found) returns the fallback rather than inert words.
 */
export type InlinePiece = string | { node: ReactNode | ((fallback: ReactNode) => ReactNode); text: string };

export type InlineDecorator = {
  id: string;
  /** `text` split into words and nodes, or null when there is nothing to draw. Runs on every render: keep it cheap. */
  decorate(text: string, scope: InlineScope): readonly InlinePiece[] | null;
};

type Registry = { decorators: Map<string, InlineDecorator>; version: number; listeners: Set<() => void> };

function registry(): Registry {
  const g = globalThis as unknown as Record<symbol, Registry | undefined>;
  const key = Symbol.for(INLINE_DECORATORS_KEY);
  return (g[key] ??= { decorators: new Map(), version: 0, listeners: new Set() });
}

const subscribe = (listener: () => void) => { const r = registry(); r.listeners.add(listener); return () => { r.listeners.delete(listener); }; };
const version = () => registry().version;

/**
 * `text` split by every registered decorator, in registration order: each decorator sees only the words the ones
 * before it left. Null when none drew anything (and always when none is registered), so callers keep their own path.
 */
export function decorateText(text: string, scope: InlineScope): InlinePiece[] | null {
  const decorators = [...registry().decorators.values()];
  if (!decorators.length || !text) return null;
  let pieces: InlinePiece[] = [text];
  let drew = false;
  for (const d of decorators) {
    const next: InlinePiece[] = [];
    for (const piece of pieces) {
      if (typeof piece !== "string") { next.push(piece); continue; }
      let out: readonly InlinePiece[] | null = null;
      // A decorator that throws leaves its words as they were: never a broken reply.
      try { out = d.decorate(piece, scope); } catch { out = null; }
      if (out?.some(p => typeof p !== "string")) { drew = true; next.push(...out); } else next.push(piece);
    }
    pieces = next;
  }
  return drew ? pieces : null;
}

type BoundaryProps = { fallback: ReactNode; children: ReactNode };
/**
 * A decorator's node, with `fallback` in its place if it throws while drawing: another plugin's bug never takes down a
 * Follow-up surface, it only loses its pill.
 */
export class DecoratorBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

/** A piece's node drawn with its fallback, inside a DecoratorBoundary. */
export function drawPiece(piece: Exclude<InlinePiece, string>, fallback: ReactNode): ReactNode {
  let node: ReactNode;
  try { node = typeof piece.node === "function" ? piece.node(fallback) : piece.node; } catch { node = fallback; }
  return createElement(DecoratorBoundary, { fallback, children: node });
}

/** `decorateText` in `workspaceId` and `colors`, re-run when a decorator registers or its data changes. */
export function useDecorate(workspaceId: string | null, colors?: object | null): (text: string) => InlinePiece[] | null {
  const v = useSyncExternalStore(subscribe, version, version);
  const c = (colors ?? null) as InlineScope["colors"];
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `v` is the registry's version: a new decorator re-decorates.
  return useCallback((text: string) => decorateText(text, { workspaceId, colors: c }), [workspaceId, c, v]);
}
