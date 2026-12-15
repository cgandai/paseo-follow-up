/**
 * Finds UI text written straight into client code instead of coming from shared/i18n.ts (invariant 199,
 * docs/translations.md). `tests/i18n-guard.test.ts` runs it over client/ and index.client.tsx and holds each file to
 * its count in tests/i18n-baseline.json: a converted file stays at 0, a new file starts at 0, so new hardcoded text
 * fails CI. `npx tsx scripts/i18n-scan.ts [--show] <files…>` lists what it finds.
 *
 * What counts as text: JSX text with a letter; a string or template in a JSX attribute (any text-like value, or any
 * value of a text prop such as `label` or `accessibilityLabel`); a text-like string inside a JSX expression; the value
 * of a text-named property (`label: "…"`, `title: "…"`). Not text: icon names, test ids, style and role values,
 * identifiers ("needs-you", "primary"), URLs and paths.
 */
import ts from "typescript-5";
import { readFileSync } from "node:fs";

/** Props that never carry words a person reads. */
const NOT_TEXT_PROPS = new Set(["testID", "nativeID", "key", "accessibilityRole", "pointerEvents", "name", "icon", "variant", "size", "tone", "kind",
  "id", "role", "href", "url", "color", "mode", "type", "side", "align", "keyboardType", "autoCapitalize", "returnKeyType", "textContentType",
  "autoComplete", "resizeMode", "importantForAccessibility", "accessibilityLiveRegion", "ellipsizeMode", "dataSet", "className", "target", "rel",
  "fontFamily", "place", "slot", "surface", "placement", "direction", "justify", "shape", "inputMode", "enterKeyHint", "focusKey", "scope", "section", "anchor"]);
/** Props and properties whose string value is words a person reads, whatever it looks like. */
const TEXT_PROPS = /^(label|title|hint|text|placeholder|accessibilityLabel|accessibilityHint|subtitle|message|description|caption|heading|tooltip|emptyText|help|confirmLabel|cancelLabel|actionLabel|aria-label|alt)$/;
const ICONISH = /icon/i;

/** A string that reads as words: has a letter, and a space, a capital start or closing punctuation; not a URL, path, colour or icon name. */
export function looksLikeText(value: string): boolean {
  const s = value.trim();
  if (!/[A-Za-z]/.test(s)) return false;
  if (/^(https?:|mailto:|\/|\.{1,2}\/|#[0-9a-f]{3,8}$|rgba?\(|hsla?\()/i.test(s)) return false;
  if (/^[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]*)+$/.test(s)) return false; // PascalCase: an icon or component name
  return /\s/.test(s) || /^[A-Z][a-z]/.test(s) || /[…?!:]$/.test(s);
}

export type Hit = { line: number; text: string };

/** The name of the attribute or property a string feeds, looking up through ternaries, `??`, `||` and parentheses. */
function ownerName(node: ts.Node): string | undefined {
  let at: ts.Node = node.parent;
  while (at && (ts.isConditionalExpression(at) || ts.isBinaryExpression(at) || ts.isParenthesizedExpression(at) || ts.isJsxExpression(at) || ts.isAsExpression(at) || ts.isArrayLiteralExpression(at))) at = at.parent;
  if (!at) return undefined;
  if (ts.isJsxAttribute(at)) return at.name.getText();
  if (ts.isPropertyAssignment(at)) return at.name.getText().replace(/^["']|["']$/g, "");
  if (ts.isVariableDeclaration(at) && ts.isIdentifier(at.name)) return at.name.text;
  return undefined;
}

function insideJsx(node: ts.Node): boolean {
  for (let at: ts.Node | undefined = node.parent; at && !ts.isSourceFile(at); at = at.parent) {
    if (ts.isJsxExpression(at) || ts.isJsxAttribute(at)) return true;
    if (ts.isFunctionLike(at) || ts.isCallExpression(at) || ts.isBlock(at)) return false;
  }
  return false;
}

/** Hardcoded UI text in one file's source. */
export function scanSource(path: string, code: string): Hit[] {
  const src = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const hits: Hit[] = [];
  const hit = (n: ts.Node, text: string) => hits.push({ line: src.getLineAndCharacterOfPosition(n.getStart(src)).line + 1, text });
  const visit = (n: ts.Node): void => {
    if (ts.isJsxText(n)) { if (/[A-Za-z]/.test(n.text)) hit(n, n.text.trim()); return; }
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n)) {
      const p = n.parent;
      if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isLiteralTypeNode(p) || ts.isExternalModuleReference(p) || ts.isCaseClause(p)) return;
      if (ts.isBinaryExpression(p) && /^(===|!==|==|!=)$/.test(p.operatorToken.getText())) return;
      if (ts.isPropertyAssignment(p) && p.name === n) return;
      if (ts.isElementAccessExpression(p)) return;
      const text = ts.isTemplateExpression(n) ? `${n.head.text}${n.templateSpans.map(s => `{}${s.literal.text}`).join("")}` : n.text;
      if (!/[A-Za-z]/.test(text)) { ts.forEachChild(n, visit); return; }
      const owner = ownerName(n);
      if (owner && (NOT_TEXT_PROPS.has(owner) || ICONISH.test(owner))) { ts.forEachChild(n, visit); return; }
      const named = owner !== undefined && TEXT_PROPS.test(owner);
      if (named || (insideJsx(n) && looksLikeText(text.replace(/{}/g, " x ")))) hit(n, text);
      ts.forEachChild(n, visit);
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(src);
  return hits;
}

export const scanFile = (path: string): Hit[] => scanSource(path, readFileSync(path, "utf8"));

if (import.meta.url === `file://${process.argv[1]}`) {
  const show = process.argv.includes("--show");
  let total = 0;
  for (const file of process.argv.slice(2).filter(a => a !== "--show")) {
    const hits = scanFile(file);
    total += hits.length;
    if (!hits.length) continue;
    console.log(`${String(hits.length).padStart(4)} ${file}`);
    if (show) for (const h of hits) console.log(`       ${file}:${h.line} ${JSON.stringify(h.text)}`);
  }
  console.log(`TOTAL ${total}`);
}
