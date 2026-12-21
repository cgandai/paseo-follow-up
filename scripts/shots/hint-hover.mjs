// --only hint-hover (invariant 1009, a hint shows): the pill popover's footer links say what they do on hover (desktop)
// and on a long-press (phone), against the link. 2026-12-17, the developer on "Don't flag finishes": "What does this
// mean? Explain on hover"; then "also this" on "Read & mute this turn". Every name and line is invented.

import * as fs from "node:fs/promises";
import { join } from "node:path";

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
let kit;
const rpc = (name, input) => ({ rpc: name, input });
const think = text => ({ item: { type: "reasoning", text } });
const bash = (command, output) => ({ item: { type: "tool_call", callId: `call-${command.length}-${output.length}`, name: "Bash", status: "completed", error: null, detail: { type: "shell", command, output } } });
const TITLE = "lantern-exports", PROMPT = "ACME-951: export the lantern logs as CSV for the ops team.";

export default {
  names: ["hint-hover"],
  review: true,
  init: k => { kit = k; },
  // Its turn ends with the review ask (the flag); a second agent's message then starts it again, so it is flagged and
  // running and the popover shows both Read & mute this turn and Don't flag finishes (as running-needs does).
  states: () => [{ key: "hint-hover", project: "app", title: TITLE, minute: 207, prompt: PROMPT,
    steps: [rpc("follow.enroll", { goal: "ACME-951 Lantern log CSV export" }),
      { item: { type: "assistant_message", text: "The CSV export streams rows now. The column order needs your review before ops gets it." } },
      rpc("follow.needs-you", { kind: "review", ask: "Check the CSV column order before the ops team gets it", context: "Nine columns, timestamp first; the old export put the lantern id first." })],
    helpers: [{ title: "Export docs", prompt: "Document the lantern CSV export for the ops runbook.", waitFor: "running",
      steps: [think("One page: the columns, then how to run it."), bash("pnpm docs:check", "ok"), { hold: true }] }] }],
  run: ({ shoot, call, seeded, home }) => shots({ shoot, call, seeded, home }),
};

const LINKS = [["mute-finishes", /^Don't flag finishes$/], ["read-mute", /^Read & mute this turn$/]];

/** Rests the pointer on a control and reads back the hover label Follow-up draws for it (invariant 1009). */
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
    throw new Error(`hint-hover: ${why}`);
  }
  await page.waitForTimeout(200);
  return shown;
}

async function shots({ shoot, call, seeded, home }) {
  const { DESKTOP, PHONE, openChat, sendAgentNote, until, inboxTicks } = kit;
  const ws = seeded.workspaces.find(w => w.key === "hint-hover");
  const scripts = JSON.parse(await fs.readFile(join(home, "fixture-scripts.json"), "utf8"));
  scripts[`agent:${ws.agentId}`] = [think("Add the lantern id back as the last column."), bash("pnpm test exports/csv", "pass 14"), { hold: true }];
  await fs.writeFile(join(home, "fixture-scripts.json"), JSON.stringify(scripts));
  await sendAgentNote(kit.client, ws.agentId, ws.helpers[0], "The runbook page is in; it lists the columns in the new order.", "shots-hint-hover-helper-note");
  await until("lantern-exports flagged and running", async () => {
    const r = (await call("follow.inbox-list", {})).rows.find(x => x.agentId === ws.agentId);
    return !!r?.needs && ["running", "initializing"].includes(r.status);
  }, { tries: 120, every: 500 });
  await inboxTicks(null, 1);
  const init = () => { try { localStorage.setItem("@paseo:plugin-execution-approval-bypass", "true"); } catch { /* none */ } };
  // A phone opens the chat at desktop width, then narrows (as chat-questions does): the phone's sidebar is a drawer.
  const popover = async (page, vp) => {
    if (vp) await page.setViewportSize(DESKTOP);
    await openChat(page, TITLE, PROMPT);
    // The workspace may open on the helper's tab; the main agent's tab holds the prompt and the pill (running-needs).
    const prompt = page.getByText(PROMPT).filter({ visible: true }).first();
    if (!await prompt.waitFor({ timeout: 5000 }).then(() => true, () => false)) {
      await kit.clickWorkspaceTab(page, kit.agentTitleFor({ title: TITLE, prompt: PROMPT }));
      await prompt.waitFor({ timeout: 30_000 });
    }
    if (vp) { await page.setViewportSize(vp); await page.waitForTimeout(600); }
    await page.getByRole("button", { name: /^Follow-up · / }).last().click();
    const pop = page.getByTestId("follow-up-pill-popover").filter({ visible: true }).last();
    await pop.waitFor({ timeout: 30_000 });
    return pop;
  };
  const link = (pop, name) => pop.getByRole("button", { name }).filter({ visible: true }).first();
  for (const [key, name] of LINKS) {
    await shoot(`hint-hover-${key}-desktop-light`, DESKTOP, "light", async page => {
      const pop = await popover(page);
      const l = link(pop, name);
      await l.waitFor({ timeout: 30_000 });
      const title = await drawTitle(page, l);
      if (title.split(/\s+/).length < 6) throw new Error(`hint-hover: ${key} says only "${title}"`);
      page.keepPointer = true;
    }, { init });
    // A phone has no hover: a real touch held on the link shows its hint against it (labelPlace).
    await shoot(`hint-hover-${key}-phone-dark`, PHONE, "dark", async page => {
      const pop = await popover(page, PHONE);
      const l = link(pop, name);
      await l.waitFor({ timeout: 30_000 });
      await l.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      const box = await l.boundingBox();
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
      await page.waitForTimeout(900);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      const tip = page.locator("#follow-up-label-tip");
      await tip.waitFor({ timeout: 10_000 });
      await page.waitForTimeout(300);
      const t = await tip.boundingBox();
      const gap = Math.max(t.x - (box.x + box.width), box.x - (t.x + t.width), t.y - (box.y + box.height), box.y - (t.y + t.height), 0);
      if (gap > 3) throw new Error(`hint-hover: the ${key} label is ${gap}px from its link`);
      page.keepPointer = true;
    }, { init, mobile: true });
  }
}

