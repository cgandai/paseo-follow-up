import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { register } from "node:module";
import { createElement, isValidElement, type ReactElement } from "react";
import { MARKED_ROWS, ROW_MARK, SIDEBAR_CARD_ROWS } from "../shared/sidebar-rows";

/**
 * Invariant 429 (`follow-ups-rows-carry-its-mark`): every sidebar row Follow-up adds, other than Follow-up's own row
 * (whose icon already is the mark), carries Follow-up's glyph, so Paseo's rows and Follow-up's read apart at a glance.
 */
register("./support/native/hooks.mjs", import.meta.url);
const root = join(import.meta.dirname, "..");
const read = (f: string) => readFile(join(root, f), "utf8");
const theme = { colors: { foregroundMuted: "#777", surface0: "#fff", surface1: "#f4f4f4", surface2: "#eee", statusWarning: "#c80" } };

test("429: the marked rows are every card row but Follow-up's own", () => {
  assert.deepEqual([...MARKED_ROWS], SIDEBAR_CARD_ROWS.map(r => r.id).filter(id => id !== "follow-up-overview"));
  assert.ok(["end", "corner"].includes(ROW_MARK), "one of the two marks");
});

test("429: every row registered outside Follow-up's own draws through OwnedSidebarRow, never a bare SidebarRow", async () => {
  const hits: string[] = [];
  for (const dir of ["client", "."]) {
    for (const name of await readdir(join(root, dir))) {
      if (!/\.tsx?$/.test(name)) continue;
      const file = dir === "." ? name : `${dir}/${name}`;
      const src = await read(file);
      if (!src.includes("addSidebarHeaderItem(")) continue;
      if (file === "client/display.tsx") continue; // Follow-up's own row: its icon is the mark.
      if (/<SidebarRow\b/.test(src)) hits.push(file);
    }
  }
  assert.deepEqual(hits, [], "a Follow-up row drawn without the mark");
  for (const f of ["client/sidebar-rows.tsx", "client/new-entry.tsx", "client/prs-entry.tsx"]) assert.match(await read(f), /<OwnedSidebarRow\b/, f);
  assert.doesNotMatch(await read("client/live.tsx"), /<OwnedSidebarRow\b/, "Follow-up's row is the mark already");
});

test("429: the end mark sits last in the trailing slot; the corner mark rides on the row's own icon", async () => {
  const { EndMark, ownedRowParts } = await import("../client/sidebar-mark");
  const count = createElement("span", { key: "n" }, "3");
  const end = ownedRowParts({ icon: "Layers", trailing: count, theme: theme as never, mark: "end" });
  assert.equal(end.icon, "Layers", "the end mark keeps the row's icon");
  const kids = (end.trailing as ReactElement<{ children: unknown[] }>).props.children as unknown[];
  assert.equal(kids.filter(Boolean).length, 2, "the count, then the mark");
  assert.equal((kids.at(-1) as ReactElement).type, EndMark, "Follow-up's glyph last");
  const bare = ownedRowParts({ icon: "Layers", trailing: undefined, theme: theme as never, mark: "end" });
  assert.ok(isValidElement(bare.trailing), "no count: the mark alone");
  const corner = ownedRowParts({ icon: "Layers", trailing: count, theme: theme as never, mark: "corner" });
  assert.equal(typeof corner.icon, "function", "a component icon: the row's glyph with Follow-up's in its corner");
  assert.equal(corner.trailing, count, "the corner mark leaves the trailing slot alone");
});
