// Preloaded (node --require) by scripts/scale-check.mjs: one full collection in the plugin worker, asked for from
// outside with SIGUSR2 (idle-floor-is-forced-once, report-only). Test harness only: nothing here ships, so it works on
// any tree scale-check measures, older ones too (--plugin-from). It is the collection the worker runs on itself after a
// burst (server/memory.ts compactHeap). Other processes (the daemon, agents) are left alone.
//   <file>.ready  this process's pid, written once the handler is in place: SIGUSR2 kills a process without one.
//   <file>        { pid, at, ok, ms } or { pid, at, ok: false, error }, replaced whole after each collection.
const file = process.env.SCALE_FORCED_GC_FILE;
if (file && process.argv.some(a => /plugin-process/.test(a))) {
  const fs = require("node:fs");
  const put = (path, text) => { fs.writeFileSync(`${path}.tmp`, text); fs.renameSync(`${path}.tmp`, path); };
  process.on("SIGUSR2", () => {
    const out = { pid: process.pid, ok: false };
    try {
      const v8 = require("node:v8");
      v8.setFlagsFromString("--expose-gc");
      const gc = require("node:vm").runInNewContext("gc");
      v8.setFlagsFromString("--no-expose-gc");
      const from = performance.now();
      gc({ type: "major", execution: "sync", flavor: "last-resort" });
      out.ms = Math.round(performance.now() - from);
      out.ok = true;
    } catch (error) { out.error = String(error?.message ?? error).slice(0, 200); }
    out.at = Date.now();
    try { put(file, JSON.stringify(out)); } catch { /* no answer: scale-check says so */ }
  });
  try { put(`${file}.ready`, String(process.pid)); } catch { /* not ready: scale-check never signals it */ }
}
