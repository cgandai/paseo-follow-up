// Every file a build step writes into the checkout (invariant GENINV). None is committed: each is in .gitignore and
// built where it's needed (npm install's prepare, npm run typecheck, every test run through tests/hermetic-env.mjs, and
// npm pack's prepack, so the package ships them). A committed generated file is one line (or a block) that every PR
// touching its source rewrites, so two such PRs conflict on it even when their sources merge cleanly: on 2026-12-18 each
// merge to main left 3 to 5 open PRs conflicting, most on shared/list-fingerprint.ts's one hash line alone.
// tests/generated-files.test.ts checks this list against the build scripts, .gitignore and the tracked tree.

/** Built by scripts/build.mjs from their sources (server/*.mjs, the list schemas, the settings screens). */
export const BUILT_FILES = [
  "server/mcp-source.ts",
  "server/hook-source.ts",
  "server/overseer-prompt-source.ts",
  "server/wait-runner-source.ts",
  "server/update-watchdog-source.ts",
  "shared/list-fingerprint.ts",
  "shared/settings-index.mjs",
  "invariants/INDEX.md",
];

/** Written by other steps: the packed client entry (prepack) and the translators' export (npm run i18n:export). */
export const OTHER_GENERATED_FILES = ["index.client.ts", "locales/en.json", "locales/en.context.json"];

export const GENERATED_FILES = [...BUILT_FILES, ...OTHER_GENERATED_FILES];
