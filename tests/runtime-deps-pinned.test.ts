// Runtime dependencies ship a pinned tree (runtime-deps-ship-a-pinned-tree). The npm package carries an
// npm-shrinkwrap.json of the runtime tree only, written at pack time from package-lock.json (scripts/shrinkwrap.mjs),
// so a user's install takes the tree that was reviewed, not whatever the ranges resolve to that day.
// scripts/check-pinned-tree.mjs checks the real tarball in test:install; these cover the rules on fixtures and the
// repository's own package.json and lock, so a dependency added without its lock fails here first.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pinProblems } from "../scripts/check-pinned-tree.mjs";
import { productionShrinkwrap, runtimeClosure } from "../scripts/shrinkwrap.mjs";

const root = new URL("../", import.meta.url);
const read = (file: string) => JSON.parse(readFileSync(new URL(file, root), "utf8"));
const pin = (name: string, version: string, extra: Record<string, unknown> = {}) => ({
  version, resolved: `https://registry.npmjs.org/${name}/-/${name.split("/").pop()}-${version}.tgz`, integrity: `sha512-${name}${version}`, license: "MIT", ...extra,
});
const pkg = { name: "acme-plugin", version: "1.0.0", license: "MIT", dependencies: { a: "1.0.0" } };
const lock = () => ({
  name: "acme-plugin", version: "1.0.0", lockfileVersion: 3, requires: true,
  packages: {
    "": { name: "acme-plugin", version: "1.0.0", dependencies: { a: "1.0.0" }, devDependencies: { tool: "^2" } },
    "node_modules/a": pin("a", "1.0.0", { dependencies: { b: "^1", c: "^1" } }),
    "node_modules/b": pin("b", "1.2.0"),
    // a nested copy wins over the hoisted one for its parent
    "node_modules/a/node_modules/c": pin("c", "1.0.1"),
    "node_modules/c": pin("c", "2.0.0", { dev: true }),
    "node_modules/tool": pin("tool", "2.0.0", { dev: true, dependencies: { b: "^1" } }),
  },
});

function packed(files: Record<string, unknown>) {
  const dir = mkdtempSync(join(tmpdir(), "follow-pinned-tree-test-"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), JSON.stringify(body));
  return dir;
}

test("the shrinkwrap carries the runtime tree only, resolved the way node resolves it", () => {
  const wrap = productionShrinkwrap(lock(), pkg);
  assert.deepEqual(Object.keys(wrap.packages), ["", "node_modules/a", "node_modules/a/node_modules/c", "node_modules/b"]);
  assert.deepEqual(wrap.packages[""], { name: "acme-plugin", version: "1.0.0", license: "MIT", dependencies: { a: "1.0.0" } });
  for (const entry of Object.values(wrap.packages)) assert.equal("dev" in entry, false);
  assert.equal(wrap.lockfileVersion, 3);
});

test("a dependency added to package.json without npm install fails at pack time", () => {
  assert.throws(() => runtimeClosure(lock(), { ...pkg, dependencies: { a: "1.0.0", d: "^1" } }), /package-lock\.json is stale/);
  const missing = lock();
  delete (missing.packages as Record<string, unknown>)["node_modules/b"];
  assert.throws(() => runtimeClosure(missing, pkg), /b \(needed by node_modules\/a\) isn't in package-lock\.json/);
});

test("an entry without a registry URL or integrity is never shipped as a pin", () => {
  const noIntegrity = lock();
  delete (noIntegrity.packages["node_modules/b"] as Record<string, unknown>).integrity;
  assert.throws(() => runtimeClosure(noIntegrity, pkg), /node_modules\/b isn't pinned/);
  const git = lock();
  (git.packages["node_modules/b"] as Record<string, unknown>).resolved = "git+ssh://git@example.com/b.git#abc";
  assert.throws(() => runtimeClosure(git, pkg), /node_modules\/b isn't pinned/);
});

test("a packed package with runtime dependencies and no shrinkwrap fails the check", () => {
  const dir = packed({ "package.json": pkg });
  try {
    assert.match(pinProblems(dir, lock()).join("\n"), /runtime dependencies \(a\) but ships no npm-shrinkwrap\.json/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a packed package with no runtime dependencies needs no shrinkwrap", () => {
  const dir = packed({ "package.json": { ...pkg, dependencies: {} } });
  try { assert.deepEqual(pinProblems(dir, lock()), []); } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the check passes the generated shrinkwrap and refuses extra, dev or drifted entries", () => {
  const good = productionShrinkwrap(lock(), pkg);
  const cases: Array<[unknown, RegExp | null]> = [
    [good, null],
    [{ ...good, packages: { ...good.packages, "node_modules/tool": lock().packages["node_modules/tool"] } }, /carries node_modules\/tool, which the runtime tree doesn't need/],
    [{ ...good, packages: { ...good.packages, "node_modules/b": { ...good.packages["node_modules/b"], dev: true } } }, /carries the dev package node_modules\/b/],
    [{ ...good, packages: { ...good.packages, "node_modules/b": { ...good.packages["node_modules/b"], version: "1.3.0" } } }, /node_modules\/b \(1\.3\.0\) differs from package-lock\.json \(1\.2\.0\)/],
    [{ ...good, packages: { ...good.packages, "": { ...good.packages[""], devDependencies: { tool: "^2" } } } }, /root lists devDependencies/],
  ];
  for (const [wrap, expected] of cases) {
    const dir = packed({ "package.json": pkg, "npm-shrinkwrap.json": wrap });
    try {
      const problems = pinProblems(dir, lock()).join("\n");
      if (expected) assert.match(problems, expected); else assert.equal(problems, "");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
});

test("this repository's runtime dependencies are pinned in its lock, and the pack writes and removes the shrinkwrap", () => {
  const ours = read("package.json");
  const wrap = productionShrinkwrap(read("package-lock.json"), ours);
  assert.ok(Object.keys(ours.dependencies ?? {}).every(name => wrap.packages[`node_modules/${name}`]), "every runtime dependency is in the shrinkwrap");
  assert.ok(ours.files.includes("npm-shrinkwrap.json"), "npm packs npm-shrinkwrap.json only when `files` lists it");
  assert.match(ours.scripts.prepack, /node scripts\/shrinkwrap\.mjs$/);
  assert.match(ours.scripts.postpack, /node scripts\/shrinkwrap\.mjs --clean$/);
  assert.match(ours.scripts["test:install"], /^node scripts\/check-pinned-tree\.mjs && /);
});
