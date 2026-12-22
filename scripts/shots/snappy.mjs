// --only snappy: how long each click takes to show (docs/testing.md "Click timing"). Times every step in scripts/snappy/steps.mjs
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { probe } from "../snappy/probe.mjs";
import { restoreWorkspaces, snapshotWorkspaces } from "../snappy/keep.mjs";
import { homeRow, openHomeRow, clickTop } from "../ui-home.mjs";

let kit;
export default {
  names: ["snappy"],
  review: true,
  paseo: 16,
  traits: ["linear-new-issues", "overseer-provider", "pr-stats", "prs-api"],
  init: k => { kit = k; },
  run: ctx => audit(ctx),
};

const results = [];
// SNAPPY_LATENCY=<ms>[,<ms>…]: each pass delays every WebSocket frame this long each way (150: a remote client over
// Paseo's relay, about 300 ms round trip). Default "0,150".
const LATS = (process.env.SNAPPY_LATENCY ?? "0,150").split(",").map(Number);
const lagged = lat => ws => { const server = ws.connectToServer(); server.onMessage(m => setTimeout(() => ws.send(m), lat)); ws.onMessage(m => setTimeout(() => server.send(m), lat)); };
const vis = l => l.filter({ visible: true }).first();
const gone = (loc, cap) => loc.first().waitFor({ state: "hidden", timeout: cap });
const shown = (loc, cap) => vis(loc).waitFor({ timeout: cap });

async function audit({ shoot, out, billing, call, home, seeded }) {
  const { DESKTOP, PHONE, openHome, openChat, openSettingsAt } = kit;
  const only = process.env.SNAPPY_ONLY ? new RegExp(process.env.SNAPPY_ONLY) : null;
  let lat = 0;
  const step = async (surface, label, page, measure, act, opts) => {
    if (only && !only.test(`${surface}:${label}`)) return;
    try {
      const r = await measure(label, act, opts); results.push({ lat, surface, ...r });
      if (r.doneError) console.log(`[snappy] FAIL ${surface}:${label}: its final state never showed: ${r.doneError}`);
    }
    catch (e) { results.push({ lat, surface, label, error: e.message.split("\n")[0] }); console.log(`[snappy] FAIL ${surface}:${label}: ${e.message.split("\n")[0]}`); }
  };
  const save = () => fs.writeFile(join(out, "snappy.json"), JSON.stringify(results, null, 1));
  const scenes = (await import("../snappy/steps.mjs")).default;
  const wanted = scenes.filter(s => !only || s.steps.some(x => only.test(`${s.surface}:${x[0]}`)));
  // What the surfaces' steps change, as seeded, before any pass; put back before every surface pass (scripts/snappy/keep.mjs).
  const snapshot = await snapshotWorkspaces(call, seeded, wanted.flatMap(s => s.keep ?? []));
  const measured = new Set();
  for (lat of LATS) for (const s of wanted) {
    if (s.once && measured.has(s.surface)) {
      results.push({ lat, surface: s.surface, label: "(skipped)", error: `not measured again in one run: ${s.once}; run SNAPPY_LATENCY=${lat} alone` });
      console.log(`[snappy] SKIP ${s.surface} at ${lat} ms: ${s.once}`); continue;
    }
    if (s.keep) { const put = await restoreWorkspaces(call, snapshot, s.keep); if (put.length) console.log(`[snappy] ${s.surface} at ${lat} ms: put back ${put.join(", ")}`); }
    measured.add(s.surface);
    await shoot(`snappy-${s.surface}`, s.phone ? PHONE : DESKTOP, "dark", async page => {
      const measure = await probe(page);
      // First load of the surface, timed from navigation.
      const t0 = Date.now();
      await s.open(page, { kit, billing, openHome, openChat, openSettingsAt, homeRow, openHomeRow, clickTop, PHONE });
      results.push({ lat, surface: s.surface, label: "(open)", done: Date.now() - t0 });
      for (const [label, act, done] of s.steps) await step(s.surface, label, page, measure, () => act(page, { homeRow, clickTop, vis, PHONE, call, home, seeded }), { done: done ? (p, cap) => done(p, cap, { vis, gone, shown }) : null });
      await save();
    }, { noWide: "audit", ...(lat ? { ws: lagged(lat) } : {}) });
  }
  await save();
}
