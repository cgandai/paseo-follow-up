// --only prs-undo: moved from scripts/screenshots.mjs (one file per scene, AGENTS.md "Screenshots and the gallery").
import * as fs from "node:fs/promises";
import { join } from "node:path";

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
let kit;

export default {
  names: ["prs-undo"],
  review: true,
  traits: ["pr-stats", "prs-api"],
  init: k => { kit = k; },
  run: ({ shoot, call }) => prsUndoShots({ shoot, call }),
};

async function prsUndoShots({ shoot, call }) {
  const { PHONE, fail, openHome, out } = kit;
  const results = [];
  const url = () => `${kit.ORIGIN.replace(/\/$/, "")}/h/${kit.SERVER_ID}/plugin/follow-up/surface/prs?param.n=${Date.now()}`;
  const visible = l => l.filter({ visible: true }).first();
  const open = async (page, vp) => {
    await page.setViewportSize(vp); await openHome(page); await page.goto(url());
    await visible(page.getByText("Rename the billing contact field")).waitFor({ timeout: 60_000 });
    await page.waitForTimeout(600);
  };
  // Each shot starts from the page as seeded: auto-merge off again on both rows (the Undo the toast offers).
  const reset = async () => { for (const key of ["example/app#2207", "example/web#334"]) await call("follow.pr-batch", { action: "auto_merge_off", keys: [key] }).catch(() => undefined); };
  const toastText = page => page.evaluate(() => [...document.querySelectorAll("[data-testid^='follow-up-toast'], [role='alert'], [role='status']")].map(el => el.innerText).join("\n"));
  const waitToast = async (page, re) => { for (let i = 0; i < 60; i++) { const t = await toastText(page); if (re.test(t)) return t; await page.waitForTimeout(500); } return await toastText(page); };
  const overflow = page => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  for (const theme of ["light", "dark"]) {
    for (const [size, vp] of [["1440", { width: 1440, height: 900 }], ["2560", { width: 2560, height: 1440 }], ["390", PHONE]]) {
      const phone = size === "390";
      await shoot(`prs-undo-row-${size}-${theme}`, vp, theme, async page => {
        await reset(); await open(page, vp);
        const row = page.locator('[data-pr-key="example/app#2207"]').first();
        await row.scrollIntoViewIfNeeded(); await row.hover();
        await visible(row.getByRole("button", { name: /^Auto-merge/ })).click();
        const text = await waitToast(page, /Auto-merge on for #2207/);
        const undo = await page.getByRole("button", { name: /^Undo/ }).filter({ visible: true }).count();
        results.push({ shot: `prs-undo-row-${size}-${theme}`, text, undo, ok: /Auto-merge on for #2207/.test(text) && undo >= 1 && !(await overflow(page)) });
      });
      await shoot(`prs-undo-batch-${size}-${theme}`, vp, theme, async page => {
        await reset(); await open(page, vp);
        if (phone) await visible(page.getByRole("button", { name: "Select", exact: true })).click();
        else await page.locator('[data-pr-key="example/app#2207"]').first().hover();
        for (const n of [2207, 334]) await visible(page.getByRole("checkbox", { name: `Select #${n}` })).click();
        await visible(page.getByLabel("Selection")).waitFor({ timeout: 30_000 });
        await visible(page.getByLabel("Selection").getByRole("button", { name: /^Auto-merge/ })).click();
        const text = await waitToast(page, /Auto-merge on for 2 PRs/);
        const undo = await page.getByRole("button", { name: /^Undo/ }).filter({ visible: true }).count();
        results.push({ shot: `prs-undo-batch-${size}-${theme}`, text, undo, ok: /Auto-merge on for 2 PRs/.test(text) && undo === 1 && !(await overflow(page)) });
      });
    }
  }
  await reset();
  await fs.writeFile(join(out, "prs-undo.json"), JSON.stringify(results, null, 2));
  const bad = results.filter(r => !r.ok);
  if (bad.length) fail(`prs-undo: ${JSON.stringify(bad)}`);
}
