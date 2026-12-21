// The compiled client's byte budget (invariant 1031, tests/client-bundle-size.test.ts).
//
// A PR is judged on its own growth: the client it ships against the client its base ships, both built on the same
// runner. 2026-12-17: the check was one absolute cap every PR measured against a moving main, so #1006 and #1009 each
// failed by about 1 KB once other PRs merged, though neither grew much, and the cap was a file 10+ open PRs edited.
// The absolute cap stays, but it is main's: judged on a push (main, release/**), at publish, and on a PR's merged tree
// too (2026-12-20: wave 1's train PR passed on growth alone and main went over the gzip cap, 758,653 against 755,356;
// the v2.10.0-beta.0 publish failed and burned its tag). A PR that changes CLIENT_BUDGET is judged against its own cap.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { BUILT_FILES } from "./generated-files.mjs";

/** What a PR may grow the compiled client without a stated reason. */
export const GROWTH_ALLOWANCE = { raw: 4_096, gzip: 1_280 };
/** The headroom main's absolute cap keeps over main when a PR sets it (CLIENT_BUDGET). */
export const CAP_HEADROOM = { raw: 49_152, gzip: 12_288 };
/** A PR that grows the client past GROWTH_ALLOWANCE adds one file here, its own, so no two PRs edit the same one. */
export const REASONS_DIR = "tests/client-growth";

/** Paseo's compile of a plugin client (compiler-build.js): a cjs bundle, then whitespace and syntax minify, names kept. */
export async function paseoCompile(code, root, externals) {
  const { build, transform } = await import("esbuild");
  const bundled = await build({
    stdin: { contents: code, loader: "js", resolveDir: root, sourcefile: "index.client.ts" }, absWorkingDir: root, bundle: true,
    format: "cjs", platform: "neutral", target: "es2020", mainFields: ["module", "main"], loader: { ".svg": "text" },
    supported: { "async-await": false }, external: externals, write: false, logLevel: "silent",
  });
  const min = await transform(bundled.outputFiles[0].text, { minifyWhitespace: true, minifySyntax: true, minifyIdentifiers: false, target: "es2020", supported: { "async-await": false } });
  return min.code;
}

export const sizeOf = code => ({ raw: Buffer.byteLength(code), gzip: gzipSync(code).length });

/** The compiled client of the tree at `root`, built with that tree's own scripts/build-client.mjs. */
export async function compiledClient(root) {
  const mod = await import(pathToFileURL(join(root, "scripts", "build-client.mjs")).href);
  return paseoCompile(await mod.buildClientEntry(), root, mod.CLIENT_EXTERNALS);
}

const git = (cwd, args, opts = {}) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts });

/**
 * The commit a PR's client is compared with, or null (judge main's cap instead). On a pull_request run the checkout is
 * the merge ref, whose first parent is the PR's base as it is now (main with every PR merged so far), so the delta is
 * this PR's change alone. CLIENT_SIZE_BASE names a base by hand (a local run).
 */
export function growthBase({ env = process.env, root }) {
  if (env.CLIENT_SIZE_BASE) return { base: git(root, ["rev-parse", env.CLIENT_SIZE_BASE]).trim(), tip: git(root, ["rev-parse", "HEAD"]).trim(), from: `CLIENT_SIZE_BASE (${env.CLIENT_SIZE_BASE})` };
  if (env.GITHUB_EVENT_NAME !== "pull_request") return null;
  const parents = git(root, ["rev-list", "--parents", "-n", "1", "HEAD"]).trim().split(" ").slice(1);
  if (parents.length < 2) return { base: null, from: "the merge ref's first parent", error: "the checkout is not the PR's merge ref (one parent)" };
  // `tip`: the PR's own head (the merge ref's second parent), whose history says whether the PR is a merge train.
  return { base: parents[0], tip: parents[1], from: "the PR's base (the merge ref's first parent)" };
}

/**
 * The PRs a merge train merged, or null when `tip` is not a train. A train is a branch whose first-parent history since
 * `base` holds merges of two or more PRs ("Merge pull request #N from ..." or "Merge #N ..."); each such merge is one
 * step, the member's own change over the train as it stood. A PR merged twice has both steps. Merges of main and the
 * train's own commits are not members: their growth is the train's own (2026-12-21: trains were judged as one sum, so
 * W1, W4 and W8 each needed a train-*.md file though every member fit its own allowance).
 */
export function trainMembers(root, base, tip) {
  const log = git(root, ["log", "--first-parent", "--format=%H %P%x09%s", `${base}..${tip}`]).split("\n").filter(Boolean);
  const members = new Map();
  for (const line of log.reverse()) {
    const [ids, subject = ""] = line.split("\t");
    const [commit, parent, ...others] = ids.split(" ");
    const pr = /^Merge (?:pull request )?#(\d+)\b/.exec(subject)?.[1];
    if (!pr || !others.length) continue;
    const name = `#${pr}`;
    members.set(name, [...(members.get(name) ?? []), { from: parent, to: commit }]);
  }
  return members.size >= 2 ? [...members].map(([name, steps]) => ({ name, steps })) : null;
}

/**
 * Whether this run may judge the PR as a merge train, and why not. Only a PR from this repository (head repo == base
 * repo, read from the event at GITHUB_EVENT_PATH) whose head branch starts with `train/` may: any branch can carry
 * "Merge #N" subjects, and each member gets a full allowance, so a fork with five made-up merges would grow the client
 * five times over (review of the train rule, 2026-12-21). A local CLIENT_SIZE_BASE run may. Anything else: one sum.
 */
export function trainAllowed({ env = process.env, readEvent = path => JSON.parse(readFileSync(path, "utf8")) } = {}) {
  if (env.CLIENT_SIZE_BASE) return { ok: true };
  if (env.GITHUB_EVENT_NAME !== "pull_request" || !env.GITHUB_EVENT_PATH) return { ok: false, why: "not a pull_request run" };
  let pr;
  try { pr = readEvent(env.GITHUB_EVENT_PATH)?.pull_request; } catch (e) { return { ok: false, why: `the event can't be read (${e?.code ?? e?.message ?? e})` }; }
  const head = pr?.head?.repo?.full_name, baseRepo = pr?.base?.repo?.full_name, ref = pr?.head?.ref ?? "";
  if (!head || head !== baseRepo) return { ok: false, why: "the PR comes from a fork" };
  if (!ref.startsWith("train/")) return { ok: false, why: `its branch ${ref} is not a train/ branch` };
  return { ok: true };
}

/**
 * The verdict for a PR that may be a merge train: the one-sum verdict, judged again per member when it is over the
 * allowance and trainAllowed lets it. `sizeAt` is baseSizeAt's shape. Returns judgeClientSize's verdict, plus `note`.
 */
export async function judgeMaybeTrain({ root, env = process.env, readEvent, found, head, base, baseBroken = null, cap, baseCap = null, reasons = [], sizeAt }) {
  const verdict = judgeClientSize({ head, base, baseBroken, cap, baseCap, reasons });
  // The gate is the bare growth against the plain GROWTH_ALLOWANCE, before any reason file's credit: a file the train's
  // own commits added must never lift the sum under the allowance and wave a member through past its own (review).
  const grew = base && ["raw", "gzip"].some(k => head[k] - base[k] > GROWTH_ALLOWANCE[k]);
  if (!grew || !found?.tip || !found.base) return { ...verdict, note: [] };
  const members = trainMembers(root, found.base, found.tip);
  if (!members) return { ...verdict, note: [] };
  const allowed = trainAllowed({ env, ...(readEvent ? { readEvent } : {}) });
  if (!allowed.ok) return { ...verdict, note: [`Merges of ${members.length} PRs, judged as one sum: ${allowed.why}.`] };
  const split = await trainGrowth(root, members, sizeAt);
  if (split.broken) return { ...verdict, note: [`A merge train, judged as one sum: ${split.broken}.`] };
  const theirs = new Set(split.members.flatMap(m => m.reasons.map(r => r.name)));
  return { ...judgeClientSize({ head, base, cap, baseCap, reasons: reasons.filter(r => !theirs.has(r.name)), train: split.members }), note: [] };
}

/**
 * Each train member's own growth and the reason files its merge added: `{ members: [{ name, growth, reasons }] }`, or
 * `{ broken }` when a step's client doesn't build (the train is then judged as one sum, as before). `sizeAt(commit)` is
 * baseSizeAt's shape; each commit is built once.
 */
export async function trainGrowth(root, members, sizeAt = commit => baseSizeAt(root, commit)) {
  const seen = new Map();
  const size = commit => { if (!seen.has(commit)) seen.set(commit, sizeAt(commit)); return seen.get(commit); };
  const out = [];
  for (const { name, steps } of members) {
    const growth = { raw: 0, gzip: 0 }, reasons = [];
    for (const { from, to } of steps) {
      const [a, b] = [await size(from), await size(to)];
      if (a.broken || b.broken) return { broken: `${name}'s step ${to.slice(0, 10)} does not build (${a.broken ?? b.broken})` };
      growth.raw += b.size.raw - a.size.raw; growth.gzip += b.size.gzip - a.size.gzip;
      reasons.push(...addedReasons(root, from, to));
    }
    out.push({ name, growth, reasons });
  }
  return { members: out };
}

/** The base commit's tree (no docs, tests or video) in a temp dir with this checkout's node_modules, for `use`. */
async function inBaseTree(root, commit, use) {
  const dir = mkdtempSync(join(tmpdir(), "follow-up-client-base-"));
  try {
    const tar = execFileSync("git", ["archive", "--format=tar", commit, "--", ".", ":(exclude)docs", ":(exclude)tests", ":(exclude)video"], { cwd: root, maxBuffer: 1 << 30 });
    execFileSync("tar", ["-x", "-C", dir], { input: tar });
    symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
    generateIn(dir);
    return await use(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/**
 * Writes the base tree's generated files (invariant 1073: never committed, so `git archive` has none) with the base's own
 * scripts/build.mjs, as npm install's prepare would. A failure here throws: it is the check's setup, not the base's
 * client, and a base that can't even generate must never pass as "does not build" (invariant 1068 covers the client
 * build only). A base from before the generator has no build step to run, and its generated files are committed.
 */
function generateIn(dir) {
  if (!existsSync(join(dir, "scripts/build.mjs"))) return;
  try { execFileSync(process.execPath, ["scripts/build.mjs"], { cwd: dir, stdio: "pipe" }); }
  catch (e) { throw new Error(`client size: the base tree's scripts/build.mjs failed, so its size can't be read:\n${String(e?.stderr ?? e?.message ?? e)}`); }
}

/**
 * A base that "doesn't build" only because a generated file is missing is the check's own setup failing, never the
 * base: say so loudly instead of judging by the cap alone (2026-12-19: after invariant 1073 every PR's base missed
 * shared/list-fingerprint.ts, and growth went unjudged).
 */
export function assertNotMissingGenerated(broken) {
  const missing = BUILT_FILES.find(f => broken.includes(f.replace(/\.(ts|mjs)$/, "")));
  if (missing) throw new Error(`client size: the base tree is missing the generated ${missing} (${broken}); the check's base setup is broken, not the base.`);
}

/** The base commit's compiled client: its tree (no docs, tests or video) in a temp dir, this checkout's node_modules. */
export async function compiledClientAt(root, commit) {
  return inBaseTree(root, commit, dir => compiledClient(dir));
}

/**
 * The client built in `dir`, or why it doesn't build (`{ broken }`: the build's first error line, past esbuild's "Build failed with N errors:" header, invariant 1068). Only the
 * build itself is caught.
 */
async function buildOrBroken(dir) {
  try { return { code: await compiledClient(dir) }; }
  catch (e) { return { broken: String(e?.message ?? e).split("\n").map(l => l.trim()).find(l => l && !/^Build failed with \d+ errors?:$/.test(l))?.slice(0, 200) ?? "build failed" }; }
}

/**
 * The base's size, or why its client doesn't build (`{ broken }`, invariant 1068). Only the build itself is caught: a
 * commit git can't find, tar, the node_modules link or the temp dir still throw, so the growth check never goes quiet.
 */
export async function baseSizeAt(root, commit) {
  return inBaseTree(root, commit, async dir => {
    const built = await buildOrBroken(dir);
    if (built.broken) assertNotMissingGenerated(built.broken);
    return built.broken ? { broken: built.broken } : { size: sizeOf(built.code) };
  });
}

/** Why the client in `dir` (a checked-out tree with its own node_modules) doesn't build, or null when it builds. */
export async function clientBuildError(dir) {
  return (await buildOrBroken(dir)).broken ?? null;
}

/**
 * A reason file: `raw: <bytes>` and `gzip: <bytes>` lines (the growth it covers over GROWTH_ALLOWANCE), then the reason
 * in words. Returns { raw, gzip, reason } or { error }.
 */
export function parseReason(name, text) {
  const num = key => { const m = new RegExp(`^${key}:\\s*([\\d_,]+)\\s*$`, "mi").exec(text); return m ? Number(m[1].replace(/[_,]/g, "")) : null; };
  const raw = num("raw"), gzip = num("gzip");
  const reason = text.split("\n").filter(l => !/^(raw|gzip):/i.test(l.trim())).join(" ").replace(/\s+/g, " ").trim();
  if (raw === null || gzip === null) return { error: `${name}: needs a "raw: <bytes>" and a "gzip: <bytes>" line` };
  if (reason.split(" ").length < 5) return { error: `${name}: says what grew the client and why, in a sentence` };
  return { raw, gzip, reason };
}

/** The file that holds main's cap, `CLIENT_BUDGET`. */
export const CAP_FILE = "tests/client-bundle-size.test.ts";

/** A `CLIENT_BUDGET = { raw, gzip }` read from the cap file's text, or null when it has none. */
export function parseCap(text) {
  const m = /CLIENT_BUDGET\s*=\s*\{\s*raw:\s*([\d_]+),\s*gzip:\s*([\d_]+)\s*\}/.exec(text);
  return m ? { raw: Number(m[1].replace(/_/g, "")), gzip: Number(m[2].replace(/_/g, "")) } : null;
}

/** Main's cap as the base commit has it (so a PR that changes CLIENT_BUDGET is seen to), or null when it has none. */
export function capAt(root, commit) {
  try { return parseCap(git(root, ["show", `${commit}:${CAP_FILE}`])); } catch { return null; }
}

/** Reason files this PR adds (present in `head`, default HEAD read from the working tree; absent in the base). */
export function addedReasons(root, base, head) {
  const names = git(root, ["diff", "--name-only", "--diff-filter=A", base, head ?? "HEAD", "--", REASONS_DIR]).split("\n").filter(n => n.endsWith(".md") && !n.endsWith("/README.md"));
  // A named revision (a train member's merge) reads that commit's file; with none, the working tree, so an uncommitted
  // edit to a reason file counts on a local run, as the client it judges is the working tree's too.
  const fromTree = n => existsSync(join(root, n)) ? readFileSync(join(root, n), "utf8") : "";
  const text = n => { if (!head) return fromTree(n); try { return git(root, ["show", `${head}:${n}`]); } catch { return ""; } };
  return names.map(n => ({ name: n, ...parseReason(n, text(n)) }));
}

const kb = n => `${n >= 0 ? "+" : ""}${n.toLocaleString("en-US")}`;

/**
 * The verdict. With a base: the PR's growth against GROWTH_ALLOWANCE plus what its own reason files cover, and the
 * merged tree (`head`, the merge ref on a PR run) against main's cap. `cap` is the cap the merged tree carries: main's,
 * or the PR's own when it changes CLIENT_BUDGET (`baseCap`, the base's, tells which); a cap the PR raises may sit at most
 * CAP_HEADROOM over main. Without a base: the size against the cap. `train` (trainGrowth's members): a merge train's
 * growth is judged per member, `reasons` then being the reason files no member added.
 */
export function judgeClientSize({ head, base = null, baseBroken = null, cap, baseCap = null, allowance = GROWTH_ALLOWANCE, reasons = [], train = null }) {
  const bad = [...reasons, ...(train ?? []).flatMap(m => m.reasons)].filter(r => r.error);
  if (bad.length) return { ok: false, lines: bad.map(r => r.error) };
  if (!base) {
    // A base whose client doesn't build (a broken main the PR repairs, invariant 1068) has no size to grow from: the head,
    // which must build, answers to the absolute cap alone. A broken base never excuses a head over the cap.
    const over = ["raw", "gzip"].filter(k => head[k] > cap[k]);
    return {
      ok: over.length === 0,
      lines: [...(baseBroken ? [`The base does not build; judged by the absolute cap (${baseBroken}).`] : []), `Compiled client ${head.raw} raw / ${head.gzip} gzip bytes, main's cap ${cap.raw} / ${cap.gzip}: ${over.length ? `over (${over.join(", ")}). Raise CLIENT_BUDGET in one PR, to main + CAP_HEADROOM, with the reason in its PR` : "within"}.`],
    };
  }
  const growth = { raw: head.raw - base.raw, gzip: head.gzip - base.gzip };
  const allowedFor = rs => ({ raw: allowance.raw + rs.reduce((s, r) => s + r.raw, 0), gzip: allowance.gzip + rs.reduce((s, r) => s + r.gzip, 0) });
  const overOf = (g, a) => ["raw", "gzip"].filter(k => g[k] > a[k]);
  const fix = (g, what) => `Shrink the change, or add ${REASONS_DIR}/${what}.md with "raw: ${Math.max(0, g.raw - allowance.raw)}", "gzip: ${Math.max(0, g.gzip - allowance.gzip)}" and why the client needs it.`;
  const allowed = allowedFor(reasons);
  let over = overOf(growth, allowed);
  const grows = `This PR grows the compiled client ${kb(growth.raw)} raw / ${kb(growth.gzip)} gzip bytes against its base (${base.raw} / ${base.gzip})`;
  const lines = [train ? `${grows}.` : `${grows}, allowed ${allowed.raw} / ${allowed.gzip}${reasons.length ? ` (${reasons.map(r => r.name).join(", ")})` : ""}: ${over.length ? "over" : "within"}.`];
  if (over.length && !train) lines.push(fix(growth, "<this-change>"));
  if (train) {
    // A merge train: each member answers for its own step, with its own allowance and the reason files its merge added;
    // what is left (the train's own commits, merges of main) answers with one allowance and the reason files no member
    // added. Main's cap below still judges the whole merged tree.
    const own = train.reduce((s, m) => ({ raw: s.raw - m.growth.raw, gzip: s.gzip - m.growth.gzip }), growth);
    const parts = [...train.map(m => ({ ...m, label: `Member ${m.name}` })), { name: "own", label: "The train's own commits", growth: own, reasons }];
    over = [];
    lines.push(`A merge train of ${train.length} PRs: each is judged on its own growth.`);
    for (const p of parts) {
      const a = allowedFor(p.reasons), o = overOf(p.growth, a);
      over.push(...o);
      lines.push(`${p.label} ${kb(p.growth.raw)} raw / ${kb(p.growth.gzip)} gzip, allowed ${a.raw} / ${a.gzip}${p.reasons.length ? ` (${p.reasons.map(r => r.name).join(", ")})` : ""}: ${o.length ? "over" : "within"}.`);
      if (o.length) lines.push(p.name === "own" ? fix(p.growth, "<this-train>") : `${fix(p.growth, "<its-change>")} The file lands in ${p.name} itself, so its merge carries it.`);
    }
  }
  // Main's cap, on the merged tree (2026-12-20). A PR that changes CLIENT_BUDGET is judged against its own new cap, which
  // may sit at most CAP_HEADROOM over main (the base, or the merged tree when it is larger).
  const raised = baseCap && (baseCap.raw !== cap.raw || baseCap.gzip !== cap.gzip);
  const overCap = ["raw", "gzip"].filter(k => head[k] > cap[k]);
  // Only a dimension the PR raises answers to the headroom: an unchanged raw cap is never judged as a raise.
  const tooHigh = raised ? ["raw", "gzip"].filter(k => cap[k] > baseCap[k] && cap[k] > Math.max(base[k], head[k]) + CAP_HEADROOM[k]) : [];
  const raise = `raise CLIENT_BUDGET (${CAP_FILE}) in one PR to main + CAP_HEADROOM (${CAP_HEADROOM.raw} / ${CAP_HEADROOM.gzip}), with the reason in that PR`;
  if (overCap.length) {
    const mainOver = ["raw", "gzip"].some(k => base[k] > (baseCap ?? cap)[k]);
    lines.push(`Main + this PR is ${head.raw} raw / ${head.gzip} gzip bytes, over ${raised ? "this PR's new" : "main's"} cap (${cap.raw} / ${cap.gzip}): over (${overCap.join(", ")}).`);
    lines.push(raised ? `Set CLIENT_BUDGET to at least the merged size, at most main + CAP_HEADROOM.`
      : mainOver ? `Main itself (${base.raw} / ${base.gzip}) is already over its cap, so trimming this PR alone won't pass: a PR that brings main back under it lands first, or one PR ${raise.replace("raise", "raises").replace(" in one PR", "")}; then rerun this check.`
      : `Trim the change, or ${raise}.`);
  }
  if (tooHigh.length) lines.push(`This PR raises CLIENT_BUDGET to ${cap.raw} / ${cap.gzip}, more than main + CAP_HEADROOM (${Math.max(base.raw, head.raw) + CAP_HEADROOM.raw} / ${Math.max(base.gzip, head.gzip) + CAP_HEADROOM.gzip}): over (${tooHigh.join(", ")}). Set it to main + CAP_HEADROOM.`);
  else if (raised && !overCap.length) lines.push(`This PR raises CLIENT_BUDGET from ${baseCap.raw} / ${baseCap.gzip} to ${cap.raw} / ${cap.gzip}: within main + CAP_HEADROOM. Say why in the PR.`);
  return { ok: over.length === 0 && overCap.length === 0 && tooHigh.length === 0, lines, growth, overGrowth: over.length > 0 };
}
