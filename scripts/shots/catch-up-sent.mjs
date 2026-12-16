// --only catch-up-sent (invariant catch-up-says-what-it-sent, docs/needs-you.md#catch-up): a note sent from Catch up's
// note box, then the card's footer and the More context panel. Phone and desktop (with --wide, 2560 too),
// light and dark. The same drive runs on a checkout without the mark, for the before render.
import { openCatchUp } from "../ui-home.mjs";

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
let kit;

export default {
  names: ["catch-up-sent"],
  review: true,
  traits: ["needs-you-states", "pick-notes-states"],
  init: k => { kit = k; },
  run: ({ shoot }) => sentShots({ shoot }),
};

const NOTE = "Hold the merge until the staging check is green.";

async function sentShots({ shoot }) {
  const { DESKTOP, PHONE, openHome } = kit;
  // The merge card (a card that isn't a question, so it has the note box), found by its header, never the rail's labels.
  const toMerge = async (page, size) => {
    await openHome(page); if (size === PHONE) await page.setViewportSize(PHONE);
    await openCatchUp(page);
    const here = () => page.getByRole("heading", { name: /Search filters/ }).filter({ visible: true }).first();
    for (let i = 0; !(await here().isVisible()); i++) {
      if (i > 30) throw new Error("catch-up-sent: no merge card");
      await page.getByRole("button", { name: /^Skip this (?!workspace)/ }).filter({ visible: true }).first().click();
      await page.waitForTimeout(250);
    }
    await page.waitForTimeout(800);
  };
  const sendNote = async page => {
    const field = page.getByLabel("Tell the agent something").filter({ visible: true }).first();
    await field.click(); await field.fill(NOTE);
    await page.getByRole("button", { name: "Send to the agent" }).filter({ visible: true }).first().click();
    await page.waitForTimeout(2500);
    await page.locator("body").click({ position: { x: 2, y: 2 } }).catch(() => undefined); // blur, so the phone's bar comes back
    await page.waitForTimeout(600);
  };
  const more = async page => {
    await page.getByRole("button", { name: /^More context$/ }).filter({ visible: true }).first().click();
    await page.getByText("I don't get it").filter({ visible: true }).first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
  };
  for (const theme of ["light", "dark"]) {
    for (const [tag, size] of [["phone", PHONE], ["desktop", DESKTOP]]) {
      await shoot(`cus-footer-${tag}-${theme}`, size, theme, async page => { await toMerge(page, size); await sendNote(page); });
      await shoot(`cus-panel-${tag}-${theme}`, size, theme, async page => { await toMerge(page, size); await sendNote(page); await more(page); });
    }
  }
}
