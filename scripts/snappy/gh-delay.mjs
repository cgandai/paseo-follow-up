// Audit-only helper: the fake gh's slow GitHub (<file>.delay, ms). Each call that waits marks itself in <file>.inside/
// while it waits, so a step can wait for the tick to reach GitHub (entered) and to leave it (left), never a fixed sleep.
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";

/** The fake gh's first lines (CommonJS, inlined into its script): wait `<file>.delay` ms, marked in `<file>.inside/`. */
export const delayPrelude = file => `try { const fs = require("fs"); const ms = Number(fs.readFileSync(${JSON.stringify(file + ".delay")}, "utf8"));
  if (ms > 0) { const mark = ${JSON.stringify(file + ".inside")} + "/" + process.pid; fs.mkdirSync(${JSON.stringify(file + ".inside")}, { recursive: true }); fs.writeFileSync(mark, "");
    try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } finally { fs.rmSync(mark, { force: true }); } } } catch {}`;

const inside = async file => { try { return (await readdir(file + ".inside")).length; } catch { return 0; } };
const tick = () => new Promise(r => setTimeout(r, 25));

/** Slow GitHub on: every fake gh call waits `ms`. */
export async function slowGh(file, ms) { await mkdir(file + ".inside", { recursive: true }); await writeFile(file + ".delay", String(ms)); }
/** Slow GitHub off. */
export const fastGh = file => rm(file + ".delay", { force: true });
/** Resolves once a fake gh call is inside its delay; throws after `cap` ms (the tick never reached GitHub). */
export async function ghEntered(file, cap = 10_000) {
  for (const end = Date.now() + cap; Date.now() < end; await tick()) if (await inside(file)) return;
  throw new Error(`no gh call reached the slow GitHub within ${cap} ms`);
}
/**
 * Resolves once no fake gh call has been inside its delay for `quiet` ms (a tick's calls run one after another, so one
 * leaving is not the tick leaving); throws after `cap` ms.
 */
export async function ghLeft(file, { quiet = 500, cap = 30_000 } = {}) {
  for (let since = null, end = Date.now() + cap; Date.now() < end; await tick()) {
    if (await inside(file)) since = null; else if ((since ??= Date.now()) <= Date.now() - quiet) return;
  }
  throw new Error(`a gh call was still inside the slow GitHub after ${cap} ms`);
}
