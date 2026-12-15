// --only reviewers-click: moved from scripts/screenshots.mjs (one file per scene, AGENTS.md "Screenshots and the gallery").
import { openHomeRow } from "../ui-home.mjs";

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
let kit;

export default {
  names: ["reviewers-click"],
  review: true,
  init: k => { kit = k; },
  run: ({ shoot }) => reviewersClickShots({ shoot }),
};

/**
 * reviewers-click (a-click-on-add-reviewers-asks, a-clicked-row-holds-its-place): five "Add reviewers to #N: Ravi and
 * Mina" rows. Before; the first click mid-request ("Requesting…", "Sending…" on a phone; the fake gh answers in 3.5 s); all five clicked one
 * after another while the first ones are still out; then every row "Requested", still in its place. The panel on
 * desktop and Home's detail pane on a phone, light and dark, each on its own workspace (a request is one-shot).
 */
async function reviewersClickShots({ shoot }) {
  const { DESKTOP, PHONE, REVIEWERS_CLICK_STATES, openChat, openHome } = kit;
  const TALL = { width: DESKTOP.width, height: 1100 };
  const label = n => `Ask Ravi and Mina to review pull request #${n}`;
  const button = (page, n) => page.getByRole("button", { name: label(n), exact: true }).filter({ visible: true }).first();
  const order = async page => page.evaluate(() => [...document.querySelectorAll('[aria-label*=" pull request #"][aria-label*="Ravi and Mina"]')].filter(e => e.offsetParent).map(e => Number(/#(\d+)$/.exec(e.getAttribute("aria-label"))[1])));
  const open = { panel: async (page, w) => { await page.setViewportSize(TALL); await openChat(page, w.title, w.prompt); await page.getByRole("button", { name: "Follow-up", exact: true }).last().click(); },
    phone: async (page, w) => { await openHome(page); await page.setViewportSize(PHONE); await openHomeRow(page, w.title); } };
  for (const w of REVIEWERS_CLICK_STATES) {
    const [, size, theme] = w.key.split("-");
    const numbers = w.prs.map(([n]) => n);
    await shoot(`rc-${size}-${theme}`, size === "panel" ? TALL : PHONE, theme, async page => {
      await open[size](page, w);
      await button(page, numbers[0]).waitFor({ timeout: 60_000 });
      await button(page, numbers[0]).scrollIntoViewIfNeeded();
      await shoot.now(`rc-before-${size}-${theme}`, page, theme);
      const before = await order(page);
      await button(page, numbers[0]).click();
      // A phone's button keeps one short word ("Asking…"); the panel says "Requesting…".
      await page.getByText(size === "phone" ? "Sending…" : "Requesting…").filter({ visible: true }).first().waitFor();
      await shoot.now(`rc-requesting-${size}-${theme}`, page, theme);
      // The other four, one after another, while the first is still out: each click lands on the row it aims at.
      for (const n of numbers.slice(1)) { await button(page, n).click(); await page.waitForTimeout(250); }
      await shoot.now(`rc-five-${size}-${theme}`, page, theme);
      for (const n of numbers) await page.getByRole("button", { name: `Requested Ravi and Mina on pull request #${n}`, exact: true }).filter({ visible: true }).first().waitFor({ timeout: 60_000 });
      await page.waitForTimeout(1500);
      const after = await order(page);
      if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error(`reviewers-click: rows moved: ${before} -> ${after}`);
    });
  }
}
