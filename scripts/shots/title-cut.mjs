// --only title-cut (invariant a-display-cut-ends-at-a-word): a blocked task with a long title asks the developer to do
// one thing (a Done card), and a needs_you decision whose question runs past a title's length. Before the fix the
// task's card title was the task's title cut at 120 characters mid-word with no "…", and the decision's title its
// question cut the same way. After it, the card keeps the task's whole title (the screen wraps or clamps it), and a
// title made from a question ends at a word with "…". `--title-cut-before` names the shots `before-title-cut-*`; run
// it from a checkout of main with this file copied in. All data fictional.
import { openHomeRow } from "../ui-home.mjs";

let kit;
const rpc = (name, input) => ({ rpc: name, input });
const msg = text => ({ item: { type: "assistant_message", text } });
const TASK = "Make the nightly export of the acme ledger survive a dropped warehouse connection, retry it twice, find the real cause, name its owner and write it up";
const ASK = "Restart the ledger box in the example rack and tell me when it's done";
const QUESTION = "Should the nightly ledger export keep retrying when the warehouse connection drops after midnight, or stop at the first failure and leave the half-written file for someone to look at in the morning?";

export default {
  names: ["title-cut"],
  review: true,
  init: k => { kit = k; },
  states: () => [{ key: "title-cut", title: "Ledger export", minute: 201, prompt: "ACME-977: make the nightly ledger export reliable.",
    steps: [rpc("follow.enroll", { goal: "ACME-977 Ledger export" }),
      msg("The retry is in. Two things wait on you."),
      rpc("follow.obligation", { title: TASK, status: "blocked", need: "action", ask: ASK, enable_follow_up: false }),
      rpc("follow.needs-you", { kind: "decision", ask: "Pick what the export does on a dropped connection",
        decisions: [{ question: QUESTION, options: [{ label: "Keep retrying" }, { label: "Stop at the first failure" }], recommend: 0 }] })] }],
  run: ({ shoot }) => shots({ shoot }),
};

async function shots({ shoot }) {
  const { PHONE, argv, openChat, openHome } = kit;
  const before = argv.includes("--title-cut-before");
  const name = n => `${before ? "before-" : ""}title-cut-${n}`;
  const spec = { title: "Ledger export", prompt: "ACME-977: make the nightly ledger export reliable." };
  const view = (page, place) => page.locator(`[data-testid="follow-up-view-${place}"]`).filter({ visible: true }).first();
  const sideways = async (page, n) => { if (await page.evaluate(() => document.documentElement.scrollWidth) > page.viewportSize().width) throw new Error(`${n} scrolls sideways`); };
  const ready = page => page.getByText(/Make the nightly export of the acme ledger/).filter({ visible: true }).first().waitFor({ timeout: 60_000 });
  const openPanel = async page => {
    await openChat(page, spec.title, spec.prompt);
    await page.keyboard.press("Control+k"); await page.keyboard.type("Follow-up: open in the side panel");
    await page.getByText("Follow-up: open in the side panel").first().waitFor(); await page.keyboard.press("Enter");
    await view(page, "panel").waitFor({ timeout: 60_000 }); await ready(page);
  };
  // The task's Done card open in the panel's Needs you: its title (the task's) and the ask under it.
  const openTask = async page => {
    await view(page, "panel").getByRole("button", { name: /^Show Make the nightly export of the acme ledger/ }).filter({ visible: true }).first().click();
    await page.getByText(ASK).filter({ visible: true }).first().waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1200);
  };
  for (const theme of ["light", "dark"]) {
    await shoot(name(`panel-${theme}`), { width: 1440, height: 1000 }, theme, async page => {
      await openPanel(page); await page.mouse.move(1200, 980); await page.waitForTimeout(1500); await sideways(page, "panel");
    });
    await shoot(name(`panel-task-${theme}`), { width: 1440, height: 1000 }, theme, async page => {
      await openPanel(page); await openTask(page); await page.mouse.move(1200, 980); await page.waitForTimeout(800); await sideways(page, "panel");
    });
    await shoot(name(`tab-1440-${theme}`), { width: 1440, height: 1000 }, theme, async page => {
      await openChat(page, spec.title, spec.prompt);
      await page.getByRole("button", { name: "Follow-up", exact: true }).last().click();
      await view(page, "tab").waitFor({ timeout: 60_000 }); await ready(page);
      await page.mouse.move(1200, 980); await page.waitForTimeout(1500); await sideways(page, "tab");
    });
    await shoot(name(`phone-${theme}`), { ...PHONE, height: 1100 }, theme, async page => {
      await openHome(page); await page.setViewportSize({ ...PHONE, height: 1100 }); await openHomeRow(page, spec.title);
      await ready(page); await page.waitForTimeout(1500); await sideways(page, "phone");
    });
  }
}
