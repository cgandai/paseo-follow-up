// --only prs-group-by-stack (invariants 1003, 1102): the Pull requests page grouped by stack (each stack's PRs together
// inside its section), and every stacked row's rail and place when not.
import * as fs from "node:fs/promises";
import { join } from "node:path";

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
let kit;

export default {
  names: ["prs-group-by-stack"],
  review: true,
  traits: ["prs-api"],
  init: k => { kit = k; },
  run: ({ shoot, call }) => groupByStackShots({ shoot, call }),
};

/**
 * Invented stacks (example/app roles: three open, the middle one returned with changes so the stack is split between Ready to
 * merge and Returned to you; example/app seats: two open over four merged, one failing; example/web totals: two waiting
 * on review) beside the plain PRs. Grouped at 1440, 1920 with a PR open, 2560, a 480 px side panel and a phone, light
 * and dark; the flat list at 1440 and a phone; then Waiting on others under Waiting longest and Title, grouped and flat,
 * so a block's move under a sort shows. Writes `prs-group-by-stack.json`: each shot's stack lines and sort labels as
 * boxes in image pixels (for the red boxes) and whether the page scrolls sideways.
 */
async function groupByStackShots({ shoot, call }) {
  const { PHONE, openHome, out, scrollsSideways } = kit;
  const url = (params = {}) => `${kit.ORIGIN.replace(/\/$/, "")}/h/${kit.SERVER_ID}/plugin/follow-up/surface/prs?${new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k, v]) => [`param.${k}`, v])), "param.n": String(Date.now()) })}`;
  const view = await call("follow.pr-inbox", { fresh: true, wait: true });
  for (const p of view.prs ?? []) await call("follow.pr-seen", { key: `${p.repo}#${p.number}`, updatedAt: p.updatedAt });
  const results = [];
  const toggle = page => page.getByRole("switch", { name: "Group by stack" }).filter({ visible: true }).first();
  const open = async (page, vp, grouped, params = {}) => {
    await page.setViewportSize(vp); await openHome(page); await page.goto(url(params));
    await toggle(page).waitFor({ timeout: 60_000 });
    await page.locator("[data-pr-key]").first().waitFor({ timeout: 60_000 });
    const on = (await toggle(page).getAttribute("aria-checked")) === "true";
    if (on !== grouped) { await toggle(page).click(); await page.waitForTimeout(400); }
    await page.waitForTimeout(1200);
  };
  const boxes = async (page, selector) => page.evaluate(sel => {
    const dpr = window.devicePixelRatio;
    return [...document.querySelectorAll(sel)].map(n => n.getBoundingClientRect()).filter(r => r.width && r.height && r.bottom > 0 && r.top < innerHeight)
      .map(r => ({ x: Math.round(r.left * dpr), y: Math.round(r.top * dpr), w: Math.round(r.width * dpr), h: Math.round(r.height * dpr) }));
  }, selector);
  const facts = async (page, shot) => {
    results.push({
      shot,
      captions: await boxes(page, '[role="heading"][aria-label^="Stack "]'),
      sorts: await boxes(page, '[aria-label^="Sorted by: "]'),
      cards: (await page.locator("body").innerText()).match(/Next to merge/g)?.length ?? 0,
      overflow: await scrollsSideways(page),
    });
  };
  const sort = async s => { const cur = await call("follow.pr-sections", {}); await call("follow.set-pr-sections", { ...cur, prefs: { ...cur.prefs, waiting: { ...cur.prefs?.waiting, sort: s } } }); };
  const sizes = [["1440", { width: 1440, height: 900 }], ["1920", { width: 1920, height: 1080 }], ["2560", { width: 2560, height: 1300 }], ["panel", { width: 480, height: 900 }], ["phone", PHONE]];
  for (const theme of ["light", "dark"]) {
    for (const [size, vp] of sizes) {
      const shot = `prs-group-by-stack-grouped-${size}-${theme}`;
      await shoot(shot, vp, theme, async page => { await open(page, vp, true); await facts(page, shot); });
    }
    const pane = `prs-group-by-stack-pane-1920-${theme}`;
    await shoot(pane, { width: 1920, height: 1080 }, theme, async page => { await open(page, { width: 1920, height: 1080 }, true, { item: "example/app#2221" }); await facts(page, pane); });
    for (const [size, vp] of [["1440", { width: 1440, height: 900 }], ["phone", PHONE]]) {
      const shot = `prs-group-by-stack-flat-${size}-${theme}`;
      await shoot(shot, vp, theme, async page => { await open(page, vp, false); await facts(page, shot); });
    }
    // Two sorts that move a block in Waiting on others, grouped, and Title flat for the before.
    for (const [s, grouped] of [["waiting", true], ["title", true], ["title", false]]) {
      await sort(s);
      const shot = `prs-group-by-stack-sort-${s}-${grouped ? "grouped" : "flat"}-1440-${theme}`;
      await shoot(shot, sizes[0][1], theme, async page => {
        await open(page, sizes[0][1], grouped);
        await page.getByLabel("Waiting on others", { exact: true }).first().scrollIntoViewIfNeeded().catch(() => {});
        await page.waitForTimeout(300);
        await facts(page, shot);
      });
    }
    await sort("updated");
  }
  await fs.writeFile(join(out, "prs-group-by-stack.json"), JSON.stringify(results, null, 2));
  console.log("prs-group-by-stack", JSON.stringify(results.map(r => ({ shot: r.shot, captions: r.captions.length, sorts: r.sorts.length, cards: r.cards, overflow: r.overflow }))));
}
