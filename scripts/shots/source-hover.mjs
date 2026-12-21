// --only source-hover: what each icon in the Assistant's row of sources says on hover and on a phone's long-press
// (an-icon-says-what-it-is). Every server name is invented.
import * as fs from "node:fs/promises";
import { join } from "node:path";

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
let kit;

export default {
  names: ["source-hover"],
  paseo: 16,
  review: true,
  traits: ["overseer-provider", "seed-audit-billing-email"],
  init: k => { kit = k; },
  run: ({ shoot, call, home }) => sourceHoverShots({ shoot, call, home }),
};

/** Servers no product or recipe matches: before, each wore the same database icon and said nothing on hover. */
export const EXTRA = ["kestrel", "orbit-store", "tidepool", "acme-wiki"];

/** Rests the pointer on a control and reads back the hover label Follow-up draws for it (invariant 1009); none fails the shot. */
async function drawTitle(page, locator) {
  // Follow-up draws the hover label itself (invariant 1009; Paseo's desktop window draws no native title), so the shot
  // shows the real label: the pointer rests on the control, and the words must be the ones the control under it carries.
  const box = await locator.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  page.keepPointer = true; // the capture leaves the pointer resting here, so the label stays up
  await page.mouse.move(x, y);
  const shown = await page.waitForFunction(() => { const el = document.getElementById("follow-up-label-tip"); return el && el.style.opacity === "1" ? el.textContent : null; }, null, { timeout: 5_000 })
    .then(h => h.jsonValue()).catch(() => null);
  const under = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("[data-hover-label]")?.getAttribute("data-hover-label") ?? null, { x, y });
  if (!shown || shown !== under) {
    const why = `hover shows ${JSON.stringify(shown)}, the control under the pointer says ${JSON.stringify(under)}`;
    throw new Error(`source-hover: ${why}`);
  }
  await page.waitForTimeout(200);
  return shown;
}

async function sourceHoverShots({ shoot, call, home }) {
  const { DESKTOP, PHONE, openHome, until } = kit;
  const visible = l => l.filter({ visible: true }).first();
  const RENAME = { issues: "linear", "team-chat": "slack", calendar: "google-calendar", notes: "notion" };
  await fs.writeFile(join(home, "sources-fixture.json"), JSON.stringify({ docs: true, rename: RENAME, extra: EXTRA }));
  await call("follow.overseer-start", {});
  const r = await call("follow.regenerate-day", {});
  if (!["started", "running"].includes(r.state)) throw new Error(`regenerate-day answered ${r.state}`);
  await until("the day's message", async () => { const d = await call("follow.daily-message", {}); return !d.running && !!d.message; }, { tries: 240, every: 250 });
  await call("follow.set-feature", { id: "compass", on: true });
  await call("follow.brief-sources", { check: true });
  await until("the sources", async () => { const v = await call("follow.brief-sources", {}); return !v.checking && EXTRA.every(n => v.sources.some(s => s.server === n)); }, { tries: 120, every: 250 });
  const open = size => async page => {
    await openHome(page); if (size) await page.setViewportSize(size);
    await visible(page.getByRole("button", { name: /^Assistant\. / })).click();
    await visible(page.getByTestId("follow-up-source-row")).waitFor({ timeout: 60_000 });
    await page.waitForTimeout(900);
  };
  const chip = (page, name = "kestrel") => visible(page.getByTestId("follow-up-source-row").getByRole("button", { name: new RegExp(`^${name}: `, "i") }));
  await shoot("source-hover-desktop-light", DESKTOP, "light", async page => {
    await open(null)(page);
    await drawTitle(page, await chip(page));
  });
  await shoot("source-hover-connect-desktop-light", DESKTOP, "light", async page => {
    await open(null)(page);
    await drawTitle(page, visible(page.getByTestId("follow-up-source-row").getByRole("button", { name: /^Connect a source/ })));
  });
  // A phone has no hover: a long-press on the mark shows the same words as a label (a real touch, held).
  await shoot("source-hover-phone-dark", PHONE, "dark", async page => {
    await open(PHONE)(page);
    // A phone fits fewer marks; warehouse (a database server) is the first generic one in its row.
    const box = await (await chip(page, "warehouse")).boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const at = [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at });
    await page.waitForTimeout(900);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await visible(page.getByText(/^Warehouse: /)).waitFor({ timeout: 10_000 });
    await page.waitForTimeout(300);
    // Invariant 1009: the label stands against the pressed icon (within 3 px), never at the screen's foot.
    const tip = await page.locator("#follow-up-label-tip").boundingBox();
    const gap = Math.max(tip.x - (box.x + box.width), box.x - (tip.x + tip.width), tip.y - (box.y + box.height), box.y - (tip.y + tip.height), 0);
    if (gap > 3) throw new Error(`long-press label is ${gap}px from its icon: ${JSON.stringify({ tip, box })}`);
  }, { mobile: true });
}
