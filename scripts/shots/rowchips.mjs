// --only rowchips: moved from scripts/screenshots.mjs (one file per scene, AGENTS.md "Screenshots and the gallery").
import * as fs from "node:fs/promises";
import { join } from "node:path";

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
let kit;

export default {
  names: ["rowchips"],
  review: true,
  init: k => { kit = k; },
  run: ({ shoot, out }) => rowChipShots({ shoot, out }),
};

async function rowChipShots({ shoot, out }) {
  const { DESKTOP, cdpRowChips, failures, log, openHome } = kit;
  const checks = [];
  const check = (name, okay, detail) => { checks.push({ name, ok: !!okay, ...detail }); if (!okay) failures.push(`rowchips: ${name}`); log(`rowchips check ${okay ? "ok" : "FAILED"}: ${name} ${JSON.stringify(detail)}`); };
  const NARROW = { width: 1024, height: 760 };
  /** Every row's chip and time boxes, from CDP's DOM.getBoxModel (border box, CSS px). */
  const measure = page => cdpRowChips(page, { rowsWithTime: true });
  const narrowTo = async (page, list) => {
    const split = await page.locator('[data-testid="follow-up-home-split"]').boundingBox();
    await page.locator('[data-testid="follow-up-home-split-side"]').evaluate((el, w) => el.style.setProperty("width", `${w}px`, "important"), Math.round(split.width - list));
    await page.waitForTimeout(400);
    const side = await page.locator('[data-testid="follow-up-home-split-side"]').boundingBox();
    return Math.round(split.width - side.width);
  };
  const overlaps = (a, b) => Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > 0.5 && Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > 0.5;
  await shoot("rowchips-check", NARROW, "dark", async page => {
    await openHome(page); await page.setViewportSize(NARROW); check("the window is 1024 px wide", (await page.evaluate(() => window.innerWidth)) === 1024, {}); await page.waitForTimeout(600);
    for (const list of [400, 360, 320]) {
      const got = await narrowTo(page, list);
      const all = await measure(page); const rows = all.filter(r => r.total > 0);
      const bad = rows.filter(r => r.chips.some(ch => overlaps(ch, r.time)) || r.time.x2 > r.row.x2 + 0.5)
        .map(r => ({ time: [Math.round(r.time.x1), Math.round(r.time.x2)], chips: r.chips.map(ch => [Math.round(ch.x1), Math.round(ch.x2)]) }));
      check(`list ${list} px: no row's chips cover its time`, rows.length > 0 && Math.abs(got - list) <= 2 && bad.length === 0, { list: got, rows: rows.length, bad });
      check(`list ${list} px: every chipped row shows a whole chip or "+N"`, rows.length > 0 && rows.every(r => r.chips.length > 0 || r.more), { shown: rows.map(r => `${r.chips.length}/${r.total}${r.more ? "+" : ""}`) });
      check(`list ${list} px: no chip is clipped to a sliver`, rows.length > 0 && rows.every(r => !r.cut.length), { cut: rows.filter(r => r.cut.length).map(r => r.cut) });
      check(`list ${list} px: no row's "+N" or running mark covers its time`, all.length > 0 && all.every(r => !r.overTime.length), { rows: all.length, running: all.filter(r => r.running).length, more: all.filter(r => r.moreBox).length, bad: all.filter(r => r.overTime.length).map(r => ({ row: r.label, over: r.overTime, px: Object.fromEntries(["row", "time", "moreBox", "running"].map(k => [k, r[k] ? [Math.round(r[k].x1), Math.round(r[k].x2)] : null])) })) });
      // A squeezed line shows words or nothing (never a lone "·" or "· …"), and the running mark's "N running" shows
      // whole or not at all ("· ◌ 1." read as a typo, 2026-12-04).
      const words = await page.evaluate(() => [...document.querySelectorAll('[id^="follow-up-row-"]')].flatMap(row => {
        const label = (row.getAttribute("aria-label") ?? "").split(". ")[0].slice(0, 48), out = [];
        const shown = (el, box) => { const a = el.getBoundingClientRect(), b = box.getBoundingClientRect(); return a.width > 0.5 && a.top < b.bottom - 1; };
        const line = row.querySelector('[data-testid="follow-up-row-line"]'), text = line?.lastElementChild;
        if (text && shown(text, line) && text.getBoundingClientRect().width < 39) out.push({ row: label, line: Math.round(text.getBoundingClientRect().width), says: text.textContent.slice(0, 24) });
        const mark = row.querySelector('[data-testid="follow-up-row-running-text"]');
        if (mark && shown(mark, mark.parentElement) && mark.scrollWidth > mark.clientWidth + 1) out.push({ row: label, mark: `${mark.clientWidth}/${mark.scrollWidth}` });
        return out;
      }));
      check(`list ${list} px: a squeezed line shows words or nothing, and "N running" is whole or gone`, words.length === 0, { bad: words });
      if (list === 320) await shoot.now("rowchips-list320-dark", page, "dark");
    }
    // a-fit-never-flips: at every list width, each row's rail settles. A fit whose result changed the width it measured
    // (the "+N" count's room) flipped a red PR chip in and out several times a second (2026-12-20). Sweep the list a
    // pixel at a time and watch each rail's state (hidden chips, "+N") for 24 frames after the first two: one change
    // at most, then still.
    const flips = [], unmeasured = [], moved = [], perWidth = [];
    for (let list = 460; list >= 300; list -= 1) {
      await page.locator('[data-testid="follow-up-home-split-side"]').evaluate((el, w) => el.style.setProperty("width", `${w}px`, "important"), Math.round((await page.locator('[data-testid="follow-up-home-split"]').boundingBox()).width - list));
      const seen = await page.evaluate(frames => new Promise(done => {
        const snap = () => Object.fromEntries([...document.querySelectorAll('[id^="follow-up-row-"]')].flatMap(row => {
          const rail = row.querySelector('[data-testid="follow-up-row-chips"]');
          // Each chip's drawn width too: the fit latch keys on it, so a folded chip must measure as it does shown.
          const widths = [...(rail.firstElementChild?.children ?? [])].map(ch => Math.round(ch.getBoundingClientRect().width)).join(",");
          return rail ? [[row.id, `${rail.querySelectorAll('[data-testid="follow-up-row-chip-hidden"]').length}/${rail.querySelector('[data-testid="follow-up-row-chips-more"]')?.textContent ?? ""}#${widths}`]] : [];
        }));
        const out = []; let n = 0;
        const tick = () => { if (n++ >= 2) out.push(snap()); if (out.length < frames) requestAnimationFrame(tick); else done(out); };
        requestAnimationFrame(tick);
      }), 24);
      // A width where no rail was sampled measured nothing: it fails rather than passing empty.
      if (!seen.length || seen.some(frame => !Object.keys(frame).length)) unmeasured.push(list);
      let most = 0;
      for (const id of Object.keys(seen[0] ?? {})) {
        const states = seen.map(s => (s[id] ?? "").split("#")[0]); const changes = states.filter((x, i) => i && x !== states[i - 1]).length;
        const widths = new Set(seen.map(s => (s[id] ?? "").split("#")[1]));
        most = Math.max(most, changes);
        if (changes > 1) flips.push({ list, row: id.slice(0, 40), changes, states: [...new Set(states)] });
        if (widths.size > 1) moved.push({ list, row: id.slice(0, 40), widths: [...widths] });
      }
      perWidth.push([list, most]);
    }
    check("every swept width measured the rails (no width passes with nothing sampled)", unmeasured.length === 0, { unmeasured: unmeasured.slice(0, 12), count: unmeasured.length });
    check("every rail settles: a row's chips change at most once at a width, then hold", flips.length === 0, { flips: flips.slice(0, 12), count: flips.length });
    check("a folded chip measures as it does shown: each chip's drawn width holds across a width's frames", moved.length === 0, { moved: moved.slice(0, 12), count: moved.length });
    await fs.writeFile(join(out, "rowchips-sweep.json"), JSON.stringify({ widths: perWidth.length, maxChanges: Math.max(0, ...perWidth.map(w => w[1])), perWidth }, null, 1));
    // The edge width as frames (2026-12-20 before/after): the list at 305 px, where main flipped a red PR chip and "+1",
    // six frames apart, with each row's label, box and rail state (hidden chips / "+N") for the red boxes.
    await narrowTo(page, 305);
    const edge = [];
    for (let f = 0; f < 6; f++) {
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const list = await page.locator('[data-testid="follow-up-home-split"]').boundingBox();
      const rows = await page.evaluate(() => [...document.querySelectorAll('[id^="follow-up-row-"]')].flatMap(row => {
        const rail = row.querySelector('[data-testid="follow-up-row-chips"]'); const b = row.getBoundingClientRect();
        return rail ? [{ label: (row.getAttribute("aria-label") ?? "").slice(0, 60), x: b.left, y: b.top, width: b.width, height: b.height,
          state: `${rail.querySelectorAll('[data-testid="follow-up-row-chip-hidden"]').length}/${rail.querySelector('[data-testid="follow-up-row-chips-more"]')?.textContent ?? ""}` }] : [];
      }));
      const clip = { x: list.x, y: list.y, width: 305, height: Math.min(list.height, 700) };
      const file = `rowchips-edge-f${f}.png`;
      await page.screenshot({ path: join(out, file), clip });
      edge.push({ file, clip, rows: rows.map(r => ({ ...r, x: r.x - clip.x, y: r.y - clip.y })) });
    }
    await fs.writeFile(join(out, "rowchips-edge.json"), JSON.stringify(edge, null, 2));
  });
  // The renders: a 1024 window as it opens, and a wide window with the list at its minimum (480).
  await shoot("rowchips-1024-dark", NARROW, "dark", async page => { await openHome(page); await page.setViewportSize(NARROW); await page.waitForTimeout(600); });
  await shoot("rowchips-list480-check", DESKTOP, "dark", async page => {
    await openHome(page); const handle = page.getByRole("separator", { name: "Resize the detail pane" }); await handle.waitFor(); await page.waitForTimeout(600);
    await handle.focus(); await page.keyboard.press("End"); await page.waitForTimeout(500); await handle.blur();
    const split = await page.locator('[data-testid="follow-up-home-split"]').boundingBox();
    const side = await page.locator('[data-testid="follow-up-home-split-side"]').boundingBox();
    check("the list's minimum is 480 px", Math.abs(split.width - side.width - 480) <= 2, { list: Math.round(split.width - side.width) });
    await shoot.now("rowchips-list480-dark", page, "dark");
    // Back to the default share for any later shot.
    await handle.focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(300);
  });
  await fs.writeFile(join(out, "rowchips.json"), JSON.stringify(checks, null, 2));
  log(`rowchips: ${checks.filter(c => c.ok).length}/${checks.length} checks passed`);
}
