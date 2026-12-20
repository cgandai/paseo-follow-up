1107. **A Display field gains no schema default** (`display-defaults-stay-unset`). Paseo's settings store saves the
   Display schema's output, defaults filled in, on every write of any field, so a `.default()` is on disk for every
   developer who ever saved anything and a stored value can never tell their choice from the default: the default can
   never change later. A new Display field is `.optional()`, and its reader says what unset means (`oneRowOn`,
   `followUpRowOn`, `rankerEnabled`); the fields that had a default before 2.9.1 stay a frozen list that may only
   shrink. 2026-12-20, the developer: "the sidebar on one row thing is not on by default to my friend that updated the
   plugin, I want that the default" (2.9.0's `enable_one_sidebar_row: false` was on every upgrader's disk). Guarded by
   `tests/display-defaults.test.ts` and `tests/one-row-default.test.ts`.
