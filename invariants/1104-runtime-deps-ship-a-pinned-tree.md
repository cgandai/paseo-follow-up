1104. **Runtime dependencies ship a pinned tree** (`runtime-deps-ship-a-pinned-tree`). A package whose `dependencies`
   aren't empty ships an `npm-shrinkwrap.json` that pins exactly their tree: each package's version, its
   registry.npmjs.org URL and its sha512 integrity, the same as package-lock.json, with nothing dev in it. Paseo installs a
   plugin from npm with `npm install --omit=dev --ignore-scripts`, and npm installs a shrinkwrapped package's tree from
   that file and checks every pin, so a user gets the tree that was reviewed, never what the ranges resolve to that day.
   prepack writes it from package-lock.json (`scripts/shrinkwrap.mjs`, which refuses a dependency the lock doesn't pin)
   and postpack removes it, so the repository keeps package-lock.json and never commits the shrinkwrap (invariant 1073).
   2026-12-20: 2.9.0 shipped opus-decoder, its first runtime dependency, with no lockfile; getpaseo/plugins REVIEW.md
   calls a needed but missing lockfile "a concrete packaging blocker". Guarded by `scripts/check-pinned-tree.mjs`
   (first in `test:install`: the packed tarball has dependencies but no shrinkwrap pinning their tree fails),
   `scripts/check-voice-install.mjs` (installed as Paseo installs from a registry: the tree is the pin, a broken pin is
   refused, a voice note decodes) and `tests/runtime-deps-pinned.test.ts`.
