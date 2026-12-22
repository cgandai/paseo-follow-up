1194. **A model Settings offers can run a job** (`an-offered-model-can-run-a-job`). Settings → Agents offers every model
   Paseo lists, and some live only in the developer's own CLI setup. A job leaves that setup out, so each CLI gets back
   the part that says where its models live, and nothing else (`server/job-models.ts`): Claude Code's endpoint variables
   and credential helpers from `settings.json`, Codex's `model_provider` (its keys by environment variable, never on the
   command line), and for a Pi model that needs one, the developer's extensions. The guard never loosens for it: no
   tools on any of them; Pi's extensions load only from 0.68.0, where `--no-tools` covers their tools, and then the
   material never passes through Pi's input, where an extension could act on it. A prompt never goes to a default
   endpoint because the developer's own couldn't be read: that job fails. A job that fails on its model says which
   model, why, and Settings → Agents (reason `model`). 2026-12-22, a user reported that every job on their Pi
   extension's model failed; Codex and Claude Code had the same gap. Guarded by `tests/offered-models.test.ts`.
