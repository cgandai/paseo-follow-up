// --only one-request-one-item (invariant 1096): an agent connects an invented service, Skyhost, for its workspace. Its
// blocked task asks "Sign in to Skyhost …" (a Done card), and an invented plugin, acme-proxy, sends its own Needs-you
// item for the same sign-in, naming that agent. Home with the workspace open, at 1440 and on a 390x844 phone, light and
// dark. Run on main for the "before" shots (`--orio-before` names them `before-orio-*`): two items, the plugin's row
// beside the card. With the change: one item, the card carrying the plugin's Sign in button. Every name is invented.

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
import { openHomeRow } from "../ui-home.mjs";

let kit;
const rpc = (name, input) => ({ rpc: name, input });
const TITLE = "Skyhost setup";
const ASK = "Sign in to Skyhost from the card in this chat (link expires in 10 min)";
const SOURCE = "acme-proxy";

export default {
  names: ["one-request-one-item"],
  review: true,
  init: k => { kit = k; },
  states: () => [{ key: "orio", project: "app", title: TITLE, minute: 211, prompt: "ACME-977: put acme.example on Skyhost with strict TLS.",
    steps: [rpc("follow.enroll", { goal: "ACME-977 acme.example on Skyhost" }),
      { item: { type: "assistant_message", text: "Skyhost is trusted for this workspace. The sign-in card is in this chat; the link expires in 10 minutes." } },
      rpc("follow.obligation", { title: "Connect Skyhost and set up acme.example (DNS, security settings)", status: "blocked", need: "action", ask: ASK, evidence: "Saved the Skyhost MCP for this workspace and started its sign-in.", enable_follow_up: false }),
      rpc("follow.needs-you", { kind: "action", ask: ASK })] }],
  run: ({ shoot, call, seeded }) => shots({ shoot, call, seeded }),
};

async function shots({ shoot: shootAny, call, seeded }) {
  const { PHONE, failures, log, openHome } = kit;
  const tag = process.argv.includes("--orio-before") ? "before-orio" : "orio";
  const shoot = (name, vp, theme, drive) => shootAny(name, vp, theme, drive, { init: () => { try { localStorage.setItem("@paseo:plugin-execution-approval-bypass", "true"); } catch { /* none */ } } });
  const ws = seeded.workspaces.find(w => w.key === "orio");
  for (let i = 0; i < 60; i++) { const w = (await call("follow.get", { workspaceId: ws.workspaceId }))?.workspace; if ((w?.questions ?? []).some(q => q.taskId && !q.answer && !q.closed)) break; await new Promise(r => setTimeout(r, 1000)); }
  const reply = await call("follow.attention-set", { source: SOURCE, ttlMs: 3_600_000, items: [{ key: "sign-in:skyhost", agentId: ws.agentId, title: "Sign in to Skyhost", detail: "Agents get its tools once you sign in.", severity: "warning",
    action: { label: "Sign in", plugin: SOURCE, rpc: "sign-in-link", input: { id: "row-1" }, opens: "link" } }] });
  log(`one-request-one-item: ${JSON.stringify(reply)}`);
  const w = (await call("follow.get", { workspaceId: ws.workspaceId }))?.workspace;
  log(`one-request-one-item ${tag}: questions ${JSON.stringify((w?.questions ?? []).map(q => ({ id: q.id, open: !q.answer && !q.closed, q: q.question })))}, alerts ${(w?.alerts ?? []).length}`);
  const settle = async (page, vp, name) => {
    page.keepPointer = true; await page.mouse.move(Math.round(vp.width / 2), 6); await page.waitForTimeout(1200);
    if (await page.evaluate(() => document.documentElement.scrollWidth) > page.viewportSize().width) failures.push(`one-request-one-item: ${name} scrolls sideways`);
    const rows = await page.evaluate(() => [...document.querySelectorAll("[aria-label]")].map(el => el.getAttribute("aria-label") ?? "").filter(l => /^Needs you: /.test(l)));
    log(`${name} needs-you rows: ${JSON.stringify(rows)}`);
  };
  // Follow-up's Home with the workspace's pane open (its Needs you), and the agent's chat (the card in the timeline).
  const toList = async page => { const b = page.getByRole("button", { name: "Back to Home" }).filter({ visible: true }); if (await b.count()) { await b.first().click(); await page.waitForTimeout(400); } };
  const home = async (page, vp) => { await openHome(page); await page.setViewportSize(vp); await page.waitForTimeout(300); await toList(page); await openHomeRow(page, TITLE); await page.getByText(/Sign in to Skyhost/).filter({ visible: true }).first().waitFor({ timeout: 60_000 }); };
  const chat = async (page, vp) => { await openHome(page); await page.setViewportSize(vp); await page.getByText(TITLE, { exact: true }).first().click({ timeout: 60_000 }); await page.getByText(/Sign in to Skyhost/).filter({ visible: true }).first().waitFor({ timeout: 60_000 }); };
  for (const theme of ["light", "dark"]) {
    for (const [label, vp] of [["1440", { width: 1440, height: 900 }], ["phone", PHONE]]) {
      const name = `${tag}-${label}-${theme}`;
      await shoot(name, vp, theme, async page => { await home(page, vp); await settle(page, vp, name); });
    }
    const name = `${tag}-chat-1440-${theme}`;
    await shoot(name, { width: 1440, height: 900 }, theme, async page => { await chat(page, { width: 1440, height: 900 }); await settle(page, { width: 1440, height: 900 }, name); });
  }
}
