// --only prs-merged: Merge on the Pull requests page says it merged and the button stays gone (merged-stays-merged).
import * as fs from "node:fs/promises";
import { join } from "node:path";

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
let kit;

export default {
  names: ["prs-merged"],
  review: true,
  traits: ["pr-stats", "prs-api"],
  init: k => { kit = k; },
  run: ({ shoot }) => prsMergedShots({ shoot }),
};

/**
 * prs-merged: a click on Merge, then the page with its toast. The fake GitHub's search keeps saying the PR is open, as
 * GitHub's does for a while after a merge. Each shot merges its own PR, once (noWide). Writes prs-merged.json.
 */
async function prsMergedShots({ shoot }) {
  const { PHONE, fail, openHome, out } = kit;
  const results = [];
  const visible = l => l.filter({ visible: true }).first();
  for (const [size, theme, vp, n] of [["1440", "light", { width: 1440, height: 900 }, 2205], ["phone", "light", PHONE, 2220]]) {
    const shot = `prs-merged-${size}-${theme}`;
    await shoot(shot, vp, theme, async page => {
      await page.setViewportSize(vp); await openHome(page);
      await page.goto(`${kit.ORIGIN.replace(/\/$/, "")}/h/${kit.SERVER_ID}/plugin/follow-up/surface/prs?param.n=${Date.now()}`);
      // The list may still redraw its rows, so each step finds the row again. A row just placed refuses a press (MOVED_MS).
      const merge = page.locator(`[data-pr-key="example/app#${n}"]`).getByRole("button", { name: /^Merge/ }).filter({ visible: true }).first();
      await merge.waitFor({ timeout: 60_000 }); await page.waitForTimeout(1500);
      await merge.click();
      const said = await visible(page.getByText(new RegExp(`^Merged #${n}\\.`))).waitFor({ timeout: 45_000 }).then(() => true, () => false);
      const button = await page.locator(`[data-pr-key="example/app#${n}"]`).getByRole("button", { name: /^Merge/ }).filter({ visible: true }).count();
      results.push({ shot, said, button, ok: said && button === 0 });
    }, { noWide: true });
  }
  await fs.writeFile(join(out, "prs-merged.json"), JSON.stringify(results, null, 2));
  const bad = results.filter(r => !r.ok);
  if (bad.length) fail(`prs-merged: ${JSON.stringify(bad)}`);
}
