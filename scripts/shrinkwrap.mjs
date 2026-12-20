// The production lockfile the npm package ships (`runtime-deps-ship-a-pinned-tree`, invariants/).
//
// Paseo installs a plugin from npm with `npm install --omit=dev --ignore-scripts` next to an installation
// package.json, so a plugin's `dependencies` resolve at install time. Without a lockfile in the tarball, a user's
// install takes whatever versions the ranges allow that day, and getpaseo/plugins REVIEW.md calls a needed but missing
// lockfile a packaging blocker. npm reads an `npm-shrinkwrap.json` inside a dependency's tarball and installs that
// package's tree exactly as written: versions, registry URLs and integrity hashes.
//
// The repository keeps package-lock.json (dev dependencies included). `prepack` writes npm-shrinkwrap.json from it
// with the runtime tree only, and `postpack` removes it: a working tree that held it would make `npm install` here
// read it instead of package-lock.json. It's in .gitignore so a failed pack never commits it.
//
//   node scripts/shrinkwrap.mjs           write npm-shrinkwrap.json
//   node scripts/shrinkwrap.mjs --clean   remove it
import { readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const SHRINKWRAP = "npm-shrinkwrap.json";
const root = fileURLToPath(new URL("..", import.meta.url));

/** Where a dependency `name` of the package at lock path `from` resolves: the nearest node_modules up the tree. */
function resolveIn(packages, from, name) {
  let base = from;
  for (;;) {
    const candidate = `${base ? `${base}/` : ""}node_modules/${name}`;
    if (packages[candidate]) return candidate;
    if (!base) return null;
    const at = base.lastIndexOf("/node_modules/");
    base = at === -1 ? "" : base.slice(0, at);
  }
}

/**
 * Every lock path the runtime tree needs, walking `dependencies` and `optionalDependencies` from the root's
 * `dependencies` (what `--omit=dev` installs; Paseo passes --legacy-peer-deps, so peers aren't followed). Throws when
 * a needed package is missing from the lock or isn't pinned (version, registry `resolved` and `integrity`): a new
 * dependency added to package.json without `npm install` fails here, not on a user's machine.
 */
export function runtimeClosure(lock, pkg) {
  const packages = lock.packages ?? {};
  const want = pkg.dependencies ?? {};
  const locked = packages[""]?.dependencies ?? {};
  if (JSON.stringify(Object.entries(want).sort()) !== JSON.stringify(Object.entries(locked).sort())) {
    throw new Error(`package-lock.json is stale: package.json dependencies ${JSON.stringify(want)} but the lock has ${JSON.stringify(locked)}; run npm install`);
  }
  const needed = new Set();
  const queue = Object.keys(want).map(name => ["", name, false]);
  while (queue.length) {
    const [from, name, optional] = queue.shift();
    const at = resolveIn(packages, from, name);
    if (!at) {
      if (optional) continue;
      throw new Error(`${name} (needed by ${from || "the package"}) isn't in package-lock.json; run npm install`);
    }
    if (needed.has(at)) continue;
    const entry = packages[at];
    if (entry.link) throw new Error(`${at} is a link; a published package can't pin a linked dependency`);
    if (!entry.version || !/^https:\/\/registry\.npmjs\.org\//.test(entry.resolved ?? "") || !/^sha512-/.test(entry.integrity ?? "")) {
      throw new Error(`${at} isn't pinned in package-lock.json (needs version, a registry.npmjs.org resolved URL and a sha512 integrity)`);
    }
    needed.add(at);
    for (const dep of Object.keys(entry.dependencies ?? {})) queue.push([at, dep, false]);
    for (const dep of Object.keys(entry.optionalDependencies ?? {})) queue.push([at, dep, true]);
  }
  return [...needed].sort();
}

/** The shrinkwrap for the packed package: the root with its runtime `dependencies` and the runtime tree, nothing dev. */
export function productionShrinkwrap(lock, pkg) {
  const packages = { "": { name: pkg.name, version: pkg.version, license: pkg.license, dependencies: { ...pkg.dependencies } } };
  for (const at of runtimeClosure(lock, pkg)) {
    const { dev, devOptional, ...entry } = lock.packages[at];
    packages[at] = entry;
  }
  return { name: pkg.name, version: pkg.version, lockfileVersion: 3, requires: true, packages };
}

if ((() => { try { return !!process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } })()) {
  const target = join(root, SHRINKWRAP);
  if (process.argv.includes("--clean")) rmSync(target, { force: true });
  else {
    const read = file => JSON.parse(readFileSync(join(root, file), "utf8"));
    const pkg = read("package.json");
    if (Object.keys(pkg.dependencies ?? {}).length === 0) rmSync(target, { force: true });
    else writeFileSync(target, `${JSON.stringify(productionShrinkwrap(read("package-lock.json"), pkg), null, 2)}\n`);
  }
}
