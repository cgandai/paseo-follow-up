1087. **A paired round measures both trees with one scale-check** (`a-paired-round-measures-both-trees-with-one-scale-check`).

Every read in the same-runner round (`scripts/scale-paired.mjs`) runs the head's `scripts/scale-check.mjs` in the
head's tree (`pairedReadCommand`, `scripts/paired-base.mjs`). The base leg measures the base's plugin, packed and
linked from the base's tree (`scale-check --plugin-from <tree>`); the nearest-buildable-ancestor walk's base is read
the same way. The release probe (`.github/workflows/scale-probe.yml`) does the same: the head's `test:scale` reads both
trees, the base's plugin from `base/`. Each read's log line names the harness that measured it.

Why: each tree's own scale-check paired a PR that changes the measurement against a base measured the old way. On
2026-12-19 #1082's round read its head through #1055's scale-check, which held each idle window about 190 s for a
settle, and its base through main's, which didn't. The pairs read -1/+8/+8/+6 MB with no worker change behind them;
the one base leg that also waited read like the heads. A difference between legs is then the worker's, never the
harness's. Guarded by `tests/scale-paired-one-harness.test.ts`.
