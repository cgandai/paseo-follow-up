// --only assistant-asks: the Assistant's open asks (invariant 1153 the-assistants-asks-are-questions). Its needs_you
// decision and action are questions on its own record: first in its side panel under "Asks you", counted on its
// sidebar row, and the same block as its chat card.
import { writeFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import { join } from "node:path";

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
let kit;

export default {
  names: ["assistant-asks"],
  review: true,
  paseo: 21,
  traits: ["overseer-provider"],
  init: k => { kit = k; },
  run: ({ shoot, call, home, out }) => assistantAsksShots({ shoot, call, home, out }),
};

const DECISION = {
  title: "Ship acme-billing's retry change today or wait for Monday?",
  context: "acme-billing's retry change is green and reviewed. Shipping today puts it out before the weekend with only two people on call; Monday gives the full team.",
  options: [
    { label: "Ship today, behind the flag", consequence: "Out today with retries off; turn them on Monday." },
    { label: "Ship today, retries on", consequence: "Out today with retries live over the weekend." },
    { label: "Wait for Monday", consequence: "Nothing goes out until Monday morning." },
  ],
};
const ACTION = { ask: "Approve acme-web's staging login in your browser", context: "acme-web's staging needs a one-time sign-in before its agent can run the checkout test. Open staging, sign in once, then press Done." };
const TURNS = [
  { prompt: "Is acme-billing ready to go out?", minutesBefore: 40, wait: DECISION.title, steps: [
    { item: { type: "assistant_message", text: "acme-billing's retry change is green and reviewed, so it can ship. Today or Monday is your call." } },
    { rpc: "follow.needs-you", input: { kind: "decision", ask: DECISION.title, context: DECISION.context, decisions: [{ question: DECISION.title, options: DECISION.options, recommend: 0 }] } },
  ] },
  { prompt: "Can acme-web's checkout test run?", minutesBefore: 25, wait: ACTION.ask, steps: [
    { item: { type: "assistant_message", text: "Its staging needs one sign-in from you first; the agent runs the test right after." } },
    { rpc: "follow.needs-you", input: { kind: "action", ask: ACTION.ask, context: ACTION.context } },
  ] },
];

/**
 * The Assistant's two asks, seeded through its real needs_you (two turns, on the daemon clock 40 and 25 minutes
 * before the pages' frozen now): desktop 1440 (chat + panel, both copies), the panel at panel width, and a phone (the
 * sidebar row, then the panel over the chat), light and dark. Writes `assistant-asks.json`: each shot's boxes (CSS
 * px) for the red marks. Fictional text only.
 */
async function assistantAsksShots({ shoot: shootAny, call, home, out }) {
  const { PHONE, BASE, VIEW, clockFile, setDaemonClock, log } = kit;
  const init = `try { localStorage.setItem("@paseo:plugin-execution-approval-bypass", "true"); } catch {}`;
  let viewAt = null;
  const shoot = (name, vp, theme, drive) => shootAny(`aa-${name}-${theme}`, vp, theme, async page => { await page.clock.setFixedTime(viewAt); await drive(page); }, { init, noWide: true });
  shoot.now = shootAny.now;
  const daemonNow = async () => { const c = JSON.parse(await fs.readFile(clockFile, "utf8")); return c.fake + (Date.now() - c.real) * c.rate; };
  const started = await call("follow.overseer-start", {});
  const stateFile = join(home, "plugin-data", "follow-up", "state.json");
  let first = null;
  for (const turn of TURNS) {
    const scripts = JSON.parse(await fs.readFile(join(home, "fixture-scripts.json"), "utf8").catch(() => "{}"));
    scripts[turn.prompt] = turn.steps;
    scripts[`agent:${started.agentId}`] = turn.steps;
    await fs.writeFile(join(home, "fixture-scripts.json"), JSON.stringify(scripts));
    // The harness clock only moves forward (seed-clock-only-moves-forward): the first ask is now, the next 15 min on.
    first ??= Math.max(await daemonNow(), BASE + VIEW - 40 * 60_000);
    const at = first + (40 - turn.minutesBefore) * 60_000;
    if (await daemonNow() < at) await setDaemonClock(at);
    await call("follow.overseer-ask", { text: turn.prompt });
    for (let i = 0; !(await fs.readFile(stateFile, "utf8").catch(() => "")).includes(turn.wait); i++) { if (i > 240) throw new Error(`the Assistant's ask never became a question: ${turn.wait}`); await new Promise(r => setTimeout(r, 250)); }
    await new Promise(r => setTimeout(r, 2000));
  }
  // The pages' now: 40 and 25 minutes after the asks, so their ages read like a live ask.
  viewAt = Math.round(first + 40 * 60_000);
  if (await daemonNow() < viewAt) await setDaemonClock(viewAt);
  const PROMPT = TURNS[1].prompt;

const visible = l => l.filter({ visible: true }).first();
  const sidebarView = async page => {
    await page.goto(`${kit.ORIGIN}/settings/sidebar`);
    await page.getByText("Default view", { exact: true }).first().click();
    await page.getByText("Follow-up: Needs you", { exact: true }).last().click();
  };
  const boxes = {};
  const box = (page, name) => page.evaluate(() => {
    const r = e => { const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
    const on = e => e && e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height > 0;
    const out = [];
    const asks = [...document.querySelectorAll('[data-testid="follow-up-assistant-asks"]')].find(on);
    if (asks) out.push({ what: "asks", ...r(asks) });
    const panel = [...document.querySelectorAll('[data-testid="follow-up-overseer-panel"]')].find(on);
    if (panel) out.push({ what: "panel", ...r(panel) });
    const row = [...document.querySelectorAll('[role="button"][aria-label^="Assistant. "]')].find(on);
    if (row) out.push({ what: "row", label: row.getAttribute("aria-label"), ...r(row) });
    return { boxes: out, overflow: document.documentElement.scrollWidth > innerWidth + 1, vw: innerWidth, vh: innerHeight };
  }).then(b => { boxes[name] = b; log(`assistant-asks: ${name}: ${b.boxes.map(x => `${x.what} ${x.x},${x.y} ${x.w}x${x.h}`).join(" | ")}`); });

  /** The sidebar's Assistant row, pressed as a person would: chat + panel beside it (desktop). */
  const openFromRow = async (page, vp) => {
    await page.setViewportSize(kit.BASE_DESKTOP);
    await sidebarView(page);
    await kit.openHome(page);
    const row = visible(page.getByTestId("plugin-sidebar-view").getByRole("button", { name: /^Assistant\. / }));
    await row.waitFor({ timeout: 60_000 });
    if (vp.width !== 1440) await page.setViewportSize(vp);
    await row.click();
    await visible(page.getByTestId("follow-up-overseer-panel")).waitFor({ timeout: 60_000 });
    await visible(page.getByText(PROMPT)).waitFor({ timeout: 60_000 }).catch(() => undefined);
    await page.waitForTimeout(2500);
    await page.mouse.move(vp.width - 5, vp.height - 5);
  };
  /** Paseo's split divider dragged so the side panel sits at `width` px. */
  const panelTo = async (page, width) => {
    const panel = visible(page.getByTestId("follow-up-overseer-panel"));
    const b = await panel.boundingBox();
    if (!b) return;
    const vp = page.viewportSize();
    const x = b.x - 2, y = b.y + Math.round(b.height / 2);
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(vp.width - width, y, { steps: 12 }); await page.mouse.up();
    await page.waitForTimeout(1200);
    await page.mouse.move(vp.width - 5, vp.height - 5);
  };
  const DESK = kit.BASE_DESKTOP;
  for (const theme of ["light", "dark"]) {
    await shoot("1440", DESK, theme, async page => {
      await openFromRow(page, DESK);
      await visible(page.getByTestId("follow-up-assistant-asks")).waitFor({ timeout: 60_000 });
      await box(page, `1440-${theme}`);
    });
    await shoot("panel-width", DESK, theme, async page => {
      await openFromRow(page, DESK);
      await visible(page.getByTestId("follow-up-assistant-asks")).waitFor({ timeout: 60_000 });
      await panelTo(page, 380);
      await box(page, `panel-width-${theme}`);
    });
    await shoot("phone", PHONE, theme, async page => {
      await sidebarView(page); await kit.openHome(page); await page.setViewportSize(PHONE); await page.waitForTimeout(400);
      const view = page.getByTestId("plugin-sidebar-view").filter({ visible: true }).first();
      for (let i = 0; i < 3 && !await view.isVisible().catch(() => false); i++) {
        const lead = await page.evaluate(() => [...document.querySelectorAll('[role="button"], button')].map(b => b.getBoundingClientRect()).filter(r => r.width && r.top < 100 && r.left < 120)
          .map(r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 }))[0] ?? null);
        if (!lead) break;
        await page.mouse.click(lead.x, lead.y); await page.waitForTimeout(1200);
      }
      const row = view.getByRole("button", { name: /^Assistant\. / }).first();
      await row.waitFor({ timeout: 60_000 });
      await box(page, `phone-row-${theme}`);
      await shoot.now(`aa-phone-row-${theme}`, page, theme);
      await row.click();
      await visible(page.getByTestId("follow-up-assistant-asks")).waitFor({ timeout: 60_000 });
      await page.waitForTimeout(1500);
      await box(page, `phone-${theme}`);
    });
  }
  writeFileSync(join(out, "assistant-asks.json"), JSON.stringify(boxes, null, 2) + "\n");
}
