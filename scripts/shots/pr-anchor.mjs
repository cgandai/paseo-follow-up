// --only pr-anchor: a PR link's preview opens against the link (invariant 461; 2026-12-17, the developer: "make it be
// next to the link"), and a loading mark shows at the link the moment the pointer is on it.
import * as fs from "node:fs/promises";
import { join } from "node:path";

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
let kit;

export default {
  names: ["pr-anchor"],
  review: true,
  traits: ["prs-api", "reviewer-ravi"],
  init: k => { kit = k; },
  run: ({ shoot, call, out }) => prAnchorShots({ shoot, call, out }),
};

/**
 * The chat's Follow-up card (its Open pull request chip, the leftmost #246 link) and the same link in the workspace's side
 * panel (the rightmost), hovered at 1440 and 2560, light and dark: the preview open (`pa-chat-*`, `pa-panel-*`), and a
 * frame taken 120 ms after the pointer arrived, before the preview opens (`pa-loading-*`). Writes pr-anchor.json: each
 * shot's link, preview and loading-mark boxes (CSS pixels), the gap between link and preview, and whether they touch.
 */
async function prAnchorShots({ shoot, call, out }) {
  const { REVIEW_MODE_STATES, openChat } = kit;
  const results = [];
  const audit = REVIEW_MODE_STATES[0];
  const view = await call("follow.pr-inbox", { fresh: true, wait: true });
  for (const p of view.prs ?? []) await call("follow.pr-seen", { key: `${p.repo}#${p.number}`, updatedAt: p.updatedAt });
  const visible = l => l.filter({ visible: true }).first();
  const preview = page => visible(page.locator("[data-follow-pr-preview]"));
  const links = page => page.locator('a[href="https://github.com/example/app/pull/246"], [role="link"][aria-label="Open pull request #246"]').filter({ visible: true });
  const pick = async (page, which) => {
    let best = null, bx = which === "chat" ? Infinity : -Infinity;
    for (const l of await links(page).all()) { const b = await l.boundingBox(); if (b && (which === "chat" ? b.x < bx : b.x > bx)) { bx = b.x; best = l; } }
    return best;
  };
  const open = async (page, vp) => {
    await page.setViewportSize(vp); await openChat(page, audit.title, audit.prompt);
    await page.getByRole("button", { name: "Follow-up", exact: true }).last().click();
    await visible(page.getByRole("link", { name: "Open pull request #246" })).waitFor({ timeout: 60_000 });
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await page.mouse.move(2, 2); await page.waitForTimeout(800);
  };
  const boxes = async (page, link) => {
    const lb = await link.boundingBox().catch(() => null);
    const pb = await preview(page).boundingBox({ timeout: 500 }).catch(() => null);
    const sb = await visible(page.locator("[data-follow-pr-loading]")).boundingBox({ timeout: 300 }).catch(() => null);
    const gap = lb && pb ? Math.max(pb.y - (lb.y + lb.height), lb.y - (pb.y + pb.height), pb.x - (lb.x + lb.width), lb.x - (pb.x + pb.width), 0) : null;
    return { link: lb, preview: pb, loading: sb, gap, touches: gap !== null && gap <= 3 };
  };
  const SIZES = [["1440", { width: 1440, height: 900 }], ["2560", { width: 2560, height: 1440 }]];
  for (const theme of ["light", "dark"]) for (const [label, vp] of SIZES) {
    for (const which of ["chat", "panel"]) await shoot(`pa-${which}-${label}-${theme}`, vp, theme, async page => {
      page.keepPointer = true; page.keepFocus = true;
      await open(page, vp);
      const link = await pick(page, which);
      for (let i = 0; i < 4; i++) { await page.mouse.move(2, 2); await page.waitForTimeout(500); await link.hover(); if (await preview(page).waitFor({ timeout: 4000 }).then(() => true, () => false)) break; }
      await page.getByText(/^A short change|^Moves the|^Webhook deliveries/).filter({ visible: true }).first().waitFor({ timeout: 20_000 }).catch(() => {});
      await page.waitForTimeout(500);
      results.push({ shot: `pa-${which}-${label}-${theme}`, ...await boxes(page, link) });
    }, { noWide: true });
    // The loading mark: 120 ms after the pointer reached the chat card's chip, well inside the hover's intent (OPEN_MS).
    await shoot(`pa-loading-${label}-${theme}`, vp, theme, async page => {
      page.keepPointer = true; page.keepFocus = true;
      await open(page, vp);
      const link = await pick(page, "chat");
      const b = await link.boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(120);
      const facts = await boxes(page, link);
      await shoot.now(`pa-loading-${label}-${theme}-mid`, page, theme);
      results.push({ shot: `pa-loading-${label}-${theme}-mid`, ...facts });
    }, { noWide: true });
  }
  await fs.writeFile(join(out, "pr-anchor.json"), JSON.stringify({ results }, null, 2));
}
