1124. **Every workflow step parses** (`every-workflow-step-parses`). Every `run:` step in `.github/workflows/` is a
   script bash accepts (`bash -n`, with GitHub's `${{ }}` expressions stood in for), because a step is otherwise only
   seen running on GitHub, where a syntax error fails it before it does anything. 2026-12-20: the release probe in
   `scale-probe.yml` echoed `${from:+ (base's plugin from base/)}` inside double quotes; the apostrophe opened a quote
   that never closed, every pair exited 2 before measuring, and the 2.10.0-beta.2 release was refused because the
   probe that confirms a drift warning (invariant 879.2) never ran. The orchestrator: "Class fix: a test that runs bash
   -n over every workflow run: block". Guarded by `tests/workflow-run-parses.test.ts`.
