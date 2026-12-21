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
  // The narrow checks, at the run's Interface size and again at 18 (`at`): every floor in a row is sized to text, so a
  // larger Interface size grows them, and the time must still outrank them all (2026-12-21: at 18 a row's title floor
  // and word filled its middle and "+N" ran onto the time at list 320, while the default passed).
  const narrowChecks = async (page, at = "") => {
    for (const list of [400, 360, 320]) {
      const got = await narrowTo(page, list);
      const all = await measure(page); const rows = all.filter(r => r.total > 0);
      const bad = rows.filter(r => r.chips.some(ch => overlaps(ch, r.time)) || r.time.x2 > r.row.x2 + 0.5)
        .map(r => ({ time: [Math.round(r.time.x1), Math.round(r.time.x2)], chips: r.chips.map(ch => [Math.round(ch.x1), Math.round(ch.x2)]) }));
      check(`list ${list} px${at}: no row's chips cover its time`, rows.length > 0 && Math.abs(got - list) <= 2 && bad.length === 0, { list: got, rows: rows.length, bad });
      check(`list ${list} px${at}: every chipped row shows a whole chip or "+N"`, rows.length > 0 && rows.every(r => r.chips.length > 0 || r.more), { shown: rows.map(r => `${r.chips.length}/${r.total}${r.more ? "+" : ""}`) });
      check(`list ${list} px${at}: no chip is clipped to a sliver`, rows.length > 0 && rows.every(r => !r.cut.length), { cut: rows.filter(r => r.cut.length).map(r => r.cut) });
      check(`list ${list} px${at}: no row's "+N" or running mark covers its time`, all.length > 0 && all.every(r => !r.overTime.length), { rows: all.length, running: all.filter(r => r.running).length, more: all.filter(r => r.moreBox).length, bad: all.filter(r => r.overTime.length).map(r => ({ row: r.label, over: r.overTime, px: Object.fromEntries(["row", "time", "moreBox", "running"].map(k => [k, r[k] ? [Math.round(r[k].x1), Math.round(r[k].x2)] : null])) })) });
      // A rail's drawn chips and "+N" stay inside the rail: it lines them up at its end, so a wrap held wider than the
      // rail spilled a red chip over the row's word (2026-12-21, Interface size 18: "Send" under "Conflict").
      const spilled = await page.evaluate(() => [...document.querySelectorAll('[data-testid="follow-up-row-chips"]')].flatMap(rail => {
        const r = rail.getBoundingClientRect();
        const drawn = [...rail.querySelectorAll('[data-testid="follow-up-row-chip"], [data-testid="follow-up-row-chips-more"]')].filter(el => !el.closest('[data-testid="follow-up-row-chip-hidden"]'));
        return drawn.map(el => el.getBoundingClientRect()).filter(b => b.width > 0.5 && (b.left < r.left - 0.5 || b.right > r.right + 0.5))
          .map(b => ({ row: (rail.closest('[id^="follow-up-row-"]')?.getAttribute("aria-label") ?? "").split(". ")[0].slice(0, 40), rail: [Math.round(r.left), Math.round(r.right)], drawn: [Math.round(b.left), Math.round(b.right)] }));
      }));
      check(`list ${list} px${at}: a rail's chips and "+N" stay inside the rail`, spilled.length === 0, { spilled });
      // The title names the item, the kind word only labels it: a title cut below its first word (at most 8 characters)
      // never sits beside a whole Permission / Decision (2026-12-21, Interface size 18: "S…" beside "Permission").
      const backwards = await page.evaluate(() => [...document.querySelectorAll('[data-testid="follow-up-row-line"]')].flatMap(line => {
        const title = line.parentElement.firstElementChild, word = title.nextElementSibling;
        if (!word || word === line) return [];
        const cut = el => el.scrollWidth > el.clientWidth + 1;
        const first = Math.min(Math.max((title.textContent.trim().split(/\s+/)[0] ?? "").length, 4), 8);
        const readable = (first + 1) * parseFloat(getComputedStyle(title).fontSize) * 0.45;
        return cut(title) && !cut(word) && title.clientWidth < readable ? [{ title: title.textContent.slice(0, 24), width: title.clientWidth, readable: Math.round(readable), word: word.textContent }] : [];
      }));
      check(`list ${list} px${at}: a title keeps its first word while its kind word is whole`, backwards.length === 0, { backwards });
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
      check(`list ${list} px${at}: a squeezed line shows words or nothing, and "N running" is whole or gone`, words.length === 0, { bad: words });
      if (list === 320) await shoot.now(`rowchips-list320${at ? "-ui18" : ""}-dark`, page, "dark");
    }
  };
  await shoot("rowchips-check", NARROW, "dark", async page => {
    await openHome(page); await page.setViewportSize(NARROW); check("the window is 1024 px wide", (await page.evaluate(() => window.innerWidth)) === 1024, {}); await page.waitForTimeout(600);
    await narrowChecks(page);
  });
  await shoot("rowchips-check-ui18", NARROW, "dark", async page => {
    // Paseo's Settings > Appearance > Interface size 18, as Paseo stores it (the harness's --ui-size does the same).
    await page.addInitScript(() => { try { const s = JSON.parse(localStorage.getItem("@paseo:app-settings") ?? "{}") ?? {}; localStorage.setItem("@paseo:app-settings", JSON.stringify({ ...s, uiBaseFontSize: 18 })); } catch {} });
    await openHome(page); await page.setViewportSize(NARROW); await page.waitForTimeout(600);
    const title = await page.evaluate(() => { const t = document.querySelector('[id^="follow-up-row-"] [data-testid="follow-up-row-line"]')?.parentElement?.firstElementChild; return t ? parseFloat(getComputedStyle(t).fontSize) : 0; });
    check("Interface size 18 reaches the rows (a 13 px title draws at 17)", title === 17, { title });
    await narrowChecks(page, " at Interface size 18");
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
