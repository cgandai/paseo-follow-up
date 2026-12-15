/**
 * How an area of Follow-up's UI text is written (docs/translations.md): each key is `[English, note]`, the note
 * telling a translator where the text shows and what it does. shared/i18n.ts splits every area into `EN` (the SDK's
 * resource shape: nested strings) and `CONTEXT` (one note per key). Keeping the English and its note side by side, one
 * file per area, lets each area's conversion land without touching another's file.
 */
export type TextDef = { readonly [key: string]: readonly [text: string, note: string] | TextDef };
/** An area's English, in the SDK's resource shape. */
export type TextOf<D> = { readonly [K in keyof D]: D[K] extends readonly [string, string] ? string : TextOf<D[K]> };

/** Declares an area's text; returns it unchanged, typed, so its keys type-check. */
export function texts<const D extends TextDef>(def: D): D { return def; }

/** The English of a definition, nested like it. */
export function textOf<D extends TextDef>(def: D): TextOf<D> {
  return Object.fromEntries(Object.entries(def).map(([key, value]) => [key, isLeaf(value) ? value[0] : textOf(value)])) as TextOf<D>;
}

/** Every key's note, flattened ("moves.signOff" → note). */
export function notesOf(def: TextDef, prefix = ""): Record<string, string> {
  return Object.fromEntries(Object.entries(def).flatMap(([key, value]) =>
    isLeaf(value) ? [[`${prefix}${key}`, value[1]]] : Object.entries(notesOf(value, `${prefix}${key}.`))));
}

function isLeaf(value: TextDef[string]): value is readonly [string, string] {
  return Array.isArray(value);
}
