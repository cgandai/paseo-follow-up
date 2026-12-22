// --only still-needed: old tasks ask "Still needed?" in one Needs-you row (invariants 1165 and 1165.2,
// docs/needs-you.md#old-tasks-still-needed).
import * as fs from "node:fs/promises";
import { join } from "node:path";

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
let kit;

const rpc = (name, input) => ({ rpc: name, input });
const msg = text => ({ item: { type: "assistant_message", text } });
const task = (title, extra = {}) => rpc("follow.obligation", { title, status: "waiting", evidence: "", enable_follow_up: false, ...extra });

/** Three workspaces whose agents recorded follow-up tasks; the scene moves the clock so most of them go quiet. */
const SN_STATES = [
  { key: "sn-web", title: "acme-web: checkout copy", minute: 8, prompt: "Rewrite the checkout copy for the new plans.",
    steps: [rpc("follow.enroll", { goal: "New checkout copy" }), task("Tell Dana's support team the plan names changed"), task("Check the checkout funnel numbers next week"), msg("Copy is live. Two follow-ups recorded.")] },
  { key: "sn-api", title: "acme-api: export endpoint", minute: 9, prompt: "Add a CSV export endpoint for invoices.",
    steps: [rpc("follow.enroll", { goal: "Invoice CSV export" }), task("Remove the old export flag once customers moved"), msg("Export shipped behind a flag. One follow-up recorded.")] },
  { key: "sn-docs", title: "acme-docs: API guide", minute: 10, prompt: "Update the API guide for the export endpoint.",
    steps: [rpc("follow.enroll", { goal: "Export docs" }), msg("Guide updated.")] },
];

export default {
  names: ["still-needed"],
  review: true,
  states: () => SN_STATES,
  init: k => { kit = k; },
  run: ({ shoot, call, seeded }) => stillNeededShots({ shoot, call, seeded }),
};

async function stillNeededShots({ shoot: shootAny, call, seeded }) {
  const { DESKTOP, PHONE, clockFile, failures, log, openHome, openSettingsAt, out, setDaemonClock, until } = kit;
  const shoot = (name, vp, theme, drive) => shootAny(name, vp, theme, drive, { init: () => { try { localStorage.setItem("@paseo:plugin-execution-approval-bypass", "true"); } catch { /* none */ } } });
  const ws = key => seeded.workspaces.find(w => w.key === key);
  const DAY = 86_400_000;
  const stepClock = async ms => { const c = JSON.parse(await fs.readFile(clockFile, "utf8")); await setDaemonClock(Math.round(c.fake + (Date.now() - c.real) * c.rate) + ms); };
  await until("the seeded tasks", async () => (await call("follow.list", {})).workspaces.filter(w => w.obligations?.length).length >= 2, { tries: 240, every: 500 });
  // Ten days on, the docs agent records its own task; fifteen more, and the first three have been quiet 25 days, this
  // one 15. One more recorded now stays out of the row (it just changed).
  await stepClock(10 * DAY);
  const docs = ws("sn-docs");
  await call("follow.obligation", { agentId: docs.agentId, title: "After the guide deploys, ask Ravi to link it from the dashboard", status: "waiting", evidence: "", enable_follow_up: false });
  await stepClock(15 * DAY);
  await call("follow.obligation", { agentId: ws("sn-api").agentId, title: "Watch the export error rate this week", status: "waiting", evidence: "", enable_follow_up: false });
  let listed = null;
  await until("the docs task still needed?", async () => { listed = await call("follow.still-needed", {}); return listed.tasks.some(t => t.workspaceTitle === "acme-docs: API guide"); }, { tries: 120, every: 500 })
    .catch(e => { throw new Error(`${e.message}: ${JSON.stringify(listed)}`); });
  log(`still-needed: ${listed.tasks.map(t => `${t.title} (${t.quietDays} d)`).join(" | ")}`);
  const n = listed.tasks.length;
  const row = page => page.getByText(`${n} tasks: still needed?`, { exact: true }).filter({ visible: true }).first();
  const review = page => page.getByRole("button", { name: /^Show the \d+ tasks/ }).filter({ visible: true }).first();
  const sideways = async (page, name) => { if (await page.evaluate(() => document.documentElement.scrollWidth) > page.viewportSize().width) failures.push(`still-needed: ${name} scrolls sideways`); };
  const park = async (page, vp) => { page.keepPointer = true; await page.mouse.move(Math.round(vp.width / 2), 6); await page.waitForTimeout(400); };
  const size = DESKTOP;
  for (const theme of ["light", "dark"]) {
    // Folded: one row for all of them, at the head of Needs you.
    await shoot(`still-needed-home-1440-${theme}`, size, theme, async page => {
      await page.setViewportSize(size); await openHome(page); await row(page).waitFor({ timeout: 60_000 });
      await park(page, size); await sideways(page, `home-1440-${theme}`);
    });
    // Opened: each task with its workspace, how long it has been quiet, Keep and Drop.
    await shoot(`still-needed-open-1440-${theme}`, size, theme, async page => {
      await page.setViewportSize(size); await openHome(page); await row(page).waitFor({ timeout: 60_000 });
      await review(page).click(); await page.getByRole("button", { name: "Keep" }).filter({ visible: true }).first().waitFor({ timeout: 10_000 });
      await park(page, size); await sideways(page, `open-1440-${theme}`);
    });
    await shoot(`still-needed-phone-390-${theme}`, PHONE, theme, async page => {
      await openHome(page); await page.setViewportSize(PHONE); await row(page).waitFor({ timeout: 60_000 });
      await review(page).click(); await page.getByRole("button", { name: "Keep" }).filter({ visible: true }).first().waitFor({ timeout: 10_000 });
      await page.waitForTimeout(500); await sideways(page, `phone-390-${theme}`);
    });
    // The setting, in Settings → Agents → With your agents, under the secret lifetime.
    await shoot(`still-needed-settings-1440-${theme}`, size, theme, async page => {
      await page.setViewportSize(size); await openSettingsAt(page, "agents", size);
      const label = page.getByText("Ask about tasks untouched for", { exact: true }).filter({ visible: true }).first();
      await label.waitFor({ timeout: 30_000 }); await label.scrollIntoViewIfNeeded(); await page.mouse.wheel(0, 200); await page.waitForTimeout(500);
      await park(page, size); await sideways(page, `settings-1440-${theme}`);
    });
  }
  // A Drop (the developer's): that task leaves the row, waived with the default note; the row counts one fewer.
  const first = listed.tasks[0];
  const dropped = await call("follow.answer-still-needed", { workspaceId: first.workspaceId, obligationId: first.obligationId, expectedRevision: first.revision, answer: "drop" });
  log(`still-needed: drop → ${dropped.text} (left ${dropped.left})`);
  if (dropped.left !== n - 1) failures.push(`still-needed: a Drop left ${dropped.left}, not ${n - 1}`);
  await shoot("still-needed-after-drop-1440-light", size, "light", async page => {
    await page.setViewportSize(size); await openHome(page);
    await page.getByText(`${n - 1} tasks: still needed?`, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 60_000 });
    await park(page, size);
  });
  await fs.writeFile(join(out, "still-needed.json"), JSON.stringify({ listed, dropped }, null, 2)).catch(() => undefined);
}
