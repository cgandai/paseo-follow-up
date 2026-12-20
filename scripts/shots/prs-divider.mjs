// --only prs-divider (invariant 1115, every-divider-is-saved): the Pull requests page's divider between the list and the
// open PR is dragged, then the page is reloaded, then opened in a fresh browser (another device): the pane keeps the
// dragged share each time. Writes prs-divider.json with each measure and check.
import * as fs from "node:fs/promises";
import { join } from "node:path";

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
let kit;

export default {
  names: ["prs-divider"],
  review: true,
  traits: ["pr-stats", "prs-api"],
  init: k => { kit = k; },
  run: ({ shoot, call, out }) => prsDividerShots({ shoot, call, out }),
};

async function prsDividerShots({ shoot, call, out }) {
  const { failures, log, openHome } = kit;
  const checks = [];
  const check = (name, okay, detail) => { checks.push({ name, ok: !!okay, ...detail }); if (!okay) failures.push(`prs-divider: ${name}`); log(`prs-divider check ${okay ? "ok" : "FAILED"}: ${name} ${JSON.stringify(detail)}`); };
  const W = { width: 1440, height: 1440 * 5 / 8 };
  const url = (item) => `${kit.ORIGIN.replace(/\/$/, "")}/h/${kit.SERVER_ID}/plugin/follow-up/surface/prs?${new URLSearchParams({ ...(item ? { "param.item": item } : {}), "param.n": String(Date.now()) })}`;
  const visible = l => l.filter({ visible: true }).first();
  const view = await call("follow.pr-inbox", { fresh: true, wait: true });
  const first = (view.prs ?? [])[0];
  if (!first) { check("the fake GitHub serves a PR", false, {}); return; }
  const key = `${first.repo}#${first.number}`;
  const handle = page => page.locator('[data-testid="follow-up-prs-split-handle"]');
  const measure = async page => {
    const split = await page.locator('[data-testid="follow-up-prs-split"]').boundingBox();
    const side = await page.locator('[data-testid="follow-up-prs-split-side"]').boundingBox();
    const h = await handle(page).boundingBox();
    return { total: Math.round(split.width), pane: Math.round(side.width), x: h.x + h.width / 2, y: h.y + h.height / 2, line: Math.round(side.x) };
  };
  const open = async page => {
    await page.setViewportSize(W); await openHome(page); await page.goto(url(key));
    await page.locator('[data-testid="follow-up-pr-pane"]').waitFor({ timeout: 60_000 });
    await visible(handle(page)).waitFor({ timeout: 30_000 }); await page.waitForTimeout(1200);
    return measure(page);
  };
  // The first frame after a load: an init script (runs on every load of the page) records the side pane's width the
  // first time the split draws it, before anything settles.
  const FIRST_FRAME = `(() => { const t0 = performance.now(); const tick = () => { const el = document.querySelector('[data-testid="follow-up-prs-split-side"]'); const w = el ? el.getBoundingClientRect().width : 0; if (w > 0) window.__firstSide = Math.round(w); else if (performance.now() - t0 < 30000) requestAnimationFrame(tick); }; requestAnimationFrame(tick); })();`;

  // The last share a drag saved. The script shoots each scene at 1440 and again at 2000 px, so the other device reads
  // whichever drag came last, drawn at its own width inside the pane's and the list's minimums (360 and 380 px).
  let saved = null;
  await shoot("prs-divider-default", W, "dark", async page => {
    const b = await open(page);
    checks.push({ name: "default share", ok: true, pane: b.pane, total: b.total, line: b.line });
  });
  await shoot("prs-divider-dragged", W, "dark", async page => {
    const before = await open(page);
    // Drag the divider 160 px to the left: the pane widens, the list narrows (both stay inside their minimums).
    await page.mouse.move(before.x, before.y); await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(before.x - i * 20, before.y, { steps: 2 });
    await page.mouse.up(); await page.waitForTimeout(1500);
    const dragged = await measure(page); saved = Math.min(0.75, Math.max(0.3, Number((dragged.pane / dragged.total).toFixed(3))));
    check("a drag widens the pane by what it moved", Math.abs(dragged.pane - before.pane - 160) <= 4, { before: before.pane, after: dragged.pane });
    // Reload the same tab: the pane draws the dragged share from its first frame and keeps it.
    await page.addInitScript(FIRST_FRAME); await page.reload();
    await page.locator('[data-testid="follow-up-pr-pane"]').waitFor({ timeout: 60_000 }); await page.waitForTimeout(1500);
    const reloaded = await measure(page);
    const firstW = await page.evaluate(() => window.__firstSide ?? null);
    check("the share survives a reload", Math.abs(reloaded.pane - dragged.pane) <= 3, { dragged: dragged.pane, reloaded: reloaded.pane, firstFrame: firstW });
    check("no jump: the reload's first frame is already the saved share", firstW != null && Math.abs(firstW - dragged.pane) <= 3, { firstFrame: firstW, dragged: dragged.pane });
    await shoot.now("prs-divider-reloaded", page, "dark");
  });
  // A fresh browser context (another device): no local seed, so the share comes from the host's Display value.
  await shoot("prs-divider-other-device", W, "dark", async page => {
    const b = await open(page);
    const want = saved == null ? null : Math.min(b.total - 380, Math.max(360, Math.round(saved * b.total)));
    check("the share follows the developer to another device", want != null && Math.abs(b.pane - want) <= 3, { saved, want, here: b.pane, total: b.total });
  });
  await fs.writeFile(join(out, "prs-divider.json"), JSON.stringify(checks, null, 2));
}
