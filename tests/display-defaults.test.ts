import test from "node:test";
import assert from "node:assert/strict";
import { displayPreferences } from "../shared/display";

/**
 * display-defaults-stay-unset (invariant 1107): Paseo's settings store saves the Display schema's output, defaults filled in, on every
 * write of any field. A field with a `.default()` is therefore on disk for every developer who ever saved anything,
 * and a stored value can't tell their choice from the default, so the default can never be changed later (2.9.0's
 * `enable_one_sidebar_row: false`). A new Display field is `.optional()` and its reader says what unset means.
 * These are the fields that had a schema default before 2.9.1; the list may only shrink.
 */
const DEFAULTED_BEFORE_291 = [
  "enable_header_button", "enable_composer_pill", "enable_inbox", "enable_inbox_pr_closed", "enable_brief_nudge",
  "enable_overseer", "enable_new_sidebar_row", "enable_catch_up_sidebar_row", "enable_dispatch", "enable_compass",
  "enable_prs", "enable_prs_sidebar_row", "enable_issues", "enable_dock_beside_chat", "enable_cards",
  "enable_chat_questions", "enable_summaries", "enable_chat_cards", "enable_workspace_view_beta",
];

test("display-defaults-stay-unset: no Display field gains a schema default Paseo would write to disk", () => {
  const filled = Object.keys(displayPreferences.schema.parse({}));
  const added = filled.filter(k => !DEFAULTED_BEFORE_291.includes(k));
  assert.deepEqual(added, [], `give ${added.join(", ")} .optional() and a reader that decides unset (oneRowOn, followUpRowOn), not .default()`);
});

test("display-defaults-stay-unset: an empty save stores nothing for sidebar_rows", () => {
  assert.equal("sidebar_rows" in displayPreferences.schema.parse({ home_sort: "recent" }), false);
});
