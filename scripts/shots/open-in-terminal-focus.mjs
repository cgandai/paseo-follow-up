// --only open-in-terminal-focus (invariant 1118, open-in-terminal-lands-on-typed-tab): the workspace already has an older
// terminal tab open and selected. Open in terminal, pressed from Home and from the side panel, must land the developer
// on the new tab that holds the typed command, never on the older one. Each shot fails unless the selected tab is the
// terminal the command went into (read by id from the tab strip, then by the daemon's capture). All data fictional.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { openHomeRow } from "../ui-home.mjs";

let kit;
const rpc = (name, input) => ({ rpc: name, input });
const msg = text => ({ item: { type: "assistant_message", text } });
const TITLE = "Demo stack deploy", PROMPT = "ACME-977: deploy the demo stack.";
const ASK = "Deploy the demo stack from your machine";
const COMMAND = "npm run deploy -- --stack demo";
const WHY = "The deploy needs your cloud login, which I can't use from here.";
const OLD = "old shell";

export default {
  names: ["open-in-terminal-focus"],
  review: true,
  paseo: 21,
  init: k => { kit = k; },
  states: () => [{ key: "oit-focus", title: TITLE, minute: 203, prompt: PROMPT,
    steps: [rpc("follow.enroll", { goal: "ACME-977 Demo stack deploy" }), msg("The build passed. The deploy needs your login."),
      rpc("follow.needs-you", { kind: "action", ask: ASK, context: WHY, command: COMMAND })] }],
  run: ({ shoot, cli, out, seeded }) => shots({ shoot, cli, out, seeded }),
};

async function shots({ shoot, cli, out, seeded }) {
  const { openChat, openHome, argv } = kit;
  const prefix = argv.includes("--open-in-terminal-before") ? "before-" : "";
  const ws = seeded.workspaces.find(w => w.key === "oit-focus");
  const view = (page, place) => page.locator(`[data-testid="follow-up-view-${place}"]`).filter({ visible: true }).first();
  const report = {};
  const ours = async () => ((await cli("terminal", "ls", "--all")) ?? []).filter(t => t.name === "npm run deploy");
  const selected = page => page.evaluate(() => [...document.querySelectorAll('[data-testid*="terminal_"][aria-selected="true"], [data-testid*="terminal_"][aria-current="page"]')]
    .filter(e => e.getClientRects().length).map(e => e.getAttribute("data-testid").replace(/^.*terminal_/, "")));
  const tabs = page => page.evaluate(() => [...document.querySelectorAll('[data-testid^="workspace-tab-"]')].map(e => `${e.getAttribute("data-testid")}=${e.getAttribute("aria-selected")}`));
  // An older terminal tab in the workspace, open and selected, as the developer had it (clicked as its own button).
  const oldTab = async page => {
    const old = await cli("terminal", "create", "--workspace", ws.workspaceId, "--name", OLD);
    const tab = page.locator(`[data-testid="workspace-tab-terminal_${old.id}"]`).filter({ visible: true }).first();
    await tab.waitFor({ timeout: 30000 });
    await tab.click();
    await page.waitForFunction(id => document.querySelector(`[data-testid="workspace-tab-terminal_${id}"]`)?.getAttribute("aria-selected") === "true", old.id, { timeout: 10000 });
    return old.id;
  };
  const openPanel = async page => {
    await page.keyboard.press("Control+k"); await page.keyboard.type("Follow-up: open in the side panel");
    await page.getByText("Follow-up: open in the side panel").first().waitFor(); await page.keyboard.press("Enter");
    await view(page, "panel").waitFor({ timeout: 60_000 }); await page.getByText(ASK).filter({ visible: true }).first().waitFor({ timeout: 60_000 });
  };
  const homeCard = async page => { await openHomeRow(page, TITLE); await page.getByText(ASK).filter({ visible: true }).first().waitFor({ timeout: 60_000 }); };
  // In the app, with no document load: the Command Center's "Follow-up: Home" opens Home while the workspace's screen
  // stays kept. The older terminal has the keyboard, so it is blurred first (Ctrl+K would go into the shell).
  const toHomeInApp = async page => {
    const url = page.url();
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.keyboard.press("Control+k"); await page.keyboard.type("Follow-up: Home");
    await page.getByText("Follow-up: Home", { exact: true }).first().waitFor(); await page.keyboard.press("Enter");
    await page.waitForURL(u => u.toString() !== url, { timeout: 30_000 });
    await homeCard(page);
  };
  const toHome = async page => { await openHome(page); await homeCard(page); };
  const press = page => page.getByRole("button", { name: "Open in terminal" }).filter({ visible: true }).first().click();
  const check = async (page, place, oldId, before) => {
    await page.getByText(/in the terminal/).filter({ visible: true }).first().waitFor({ timeout: 45_000 }).catch(() => {});
    const made = (await ours()).filter(t => !before.has(t.id));
    if (made.length !== 1) throw new Error(`${place}: Open in terminal made ${made.length} terminals`);
    const typed = made[0].id;
    let sel = [];
    for (let i = 0; i < 20; i++) { sel = await selected(page); if (sel.includes(typed)) break; await page.waitForTimeout(500); }
    // Read again after the terminal settles: a late focus change would move the developer off the typed tab.
    await page.waitForTimeout(4000); sel = await selected(page);
    const lines = ((await cli("terminal", "capture", "-S", typed)).lines ?? []).join("");
    const hint = await page.getByText(/in the terminal/).filter({ visible: true }).allTextContents().catch(() => []);
    report[place] = { typedInto: typed, older: oldId, selected: sel, holdsCommand: lines.includes(COMMAND), url: page.url().replace(/^https?:\/\/[^/]+/, ""), hint };
    if (strict && !report[place].holdsCommand) throw new Error(`${place}: the terminal ${typed} doesn't hold the command`);
    writeFileSync(join(out, `${prefix}open-in-terminal-focus.json`), JSON.stringify(report, null, 2));
    console.log(`[oit-focus] ${place} ${JSON.stringify(report[place])} tabs=${JSON.stringify(await tabs(page))}`);
    return { typed, sel };
  };
  const strict = !prefix;
  // Each way the developer reaches the card with the older tab in front.
  const ways = {
    // The side panel beside the workspace, the older terminal tab in front.
    panel: async page => { await openChat(page, TITLE, PROMPT); await openPanel(page); return oldTab(page); },
    // Home, with the workspace's screen still kept by the app.
    home: async page => { await openChat(page, TITLE, PROMPT); const id = await oldTab(page); await toHomeInApp(page); return id; },
    // Home after the app reloaded (the workspace's screen not mounted, as after hours away).
    "home-reloaded": async page => { await openChat(page, TITLE, PROMPT); const id = await oldTab(page); await page.reload(); await toHome(page); return id; },
  };
  const WAYS_FLAG = "--oit-ways=";
  const only = argv.find(a => a.startsWith(WAYS_FLAG))?.slice(WAYS_FLAG.length).split(",");
  const unknown = (only ?? []).filter(w => !(w in ways));
  if (unknown.length) throw new Error(`${WAYS_FLAG}: unknown ${unknown.join(",")} (known: ${Object.keys(ways).join(",")})`);
  for (const [place, reach] of Object.entries(ways)) if (!only || only.includes(place)) await shoot(`${prefix}open-in-terminal-focus-${place}`, { width: 1440, height: 1000 }, "dark", async page => {
    const oldId = await reach(page);
    const before = new Set((await ours()).map(t => t.id));
    await press(page);
    const { typed, sel } = await check(page, place, oldId, before);
    await page.mouse.move(1200, 960); await page.waitForTimeout(500);
    if (strict && !(sel.length === 1 && sel[0] === typed)) throw new Error(`${place}: landed on ${sel.join(",") || "no terminal"}, typed into ${typed}`);
  });
}
