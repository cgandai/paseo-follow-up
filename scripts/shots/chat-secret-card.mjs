// --only chat-secret-card (invariant 1136, an-open-secret-shows-its-field-wherever-its-agent-asks): a tracked
// workspace's main agent asks for STRIPE_SECRET_KEY with request_secrets, then ends its turn with a needs_you action
// asking the developer to paste it. The agent's chat at 1440, light and dark. Run on main for the "before" shots
// (`--csc-before` names them `before-csc-*`): the chat card is the plain action, no field. With the change: the chat's
// Needs you block, the secret's row with its masked field and Write. Every name is invented.

let kit;
const rpc = (name, input) => ({ rpc: name, input });
const TITLE = "acme-checkout-tests";
const PROMPT = "EX-512: run the checkout tests against the payment provider's test mode.";
const ASK = "Paste the STRIPE_SECRET_KEY secret so I can run the checkout tests";

export default {
  names: ["chat-secret-card"],
  review: true,
  init: k => { kit = k; },
  states: () => [{ key: "csc", project: "app", title: TITLE, minute: 95, prompt: PROMPT,
    steps: [rpc("follow.enroll", { goal: "EX-512 Checkout tests in test mode" }),
      { item: { type: "assistant_message", text: "The checkout suite is ready. It needs the test-mode key to run." } },
      rpc("follow.needs-you", { kind: "action", ask: ASK, context: "Test mode only; the key starts with sk_test_." })] }],
  run: ({ shoot, call, seeded }) => shots({ shoot, call, seeded }),
};

async function shots({ shoot: shootAny, call, seeded }) {
  const { DESKTOP, failures, log, openHome } = kit;
  const tag = process.argv.includes("--csc-before") ? "before-csc" : "csc";
  const shoot = (name, vp, theme, drive) => shootAny(name, vp, theme, drive, { init: () => { try { localStorage.setItem("@paseo:plugin-execution-approval-bypass", "true"); } catch { /* none */ } } });
  const ws = seeded.workspaces.find(w => w.key === "csc");
  // Another scene's narrowing filter (one-row, running-needs, …) can drop this scene's workspace from the seed.
  if (!ws) { failures.push("chat-secret-card: its workspace wasn't seeded; run it without a scene that narrows the seed (one-row, running-needs, …)"); return; }
  log(`chat-secret-card: ${JSON.stringify(await call("follow.agent-act", { agentId: ws.agentId, tool: "request_secrets", args: { why: "Run the checkout tests against test mode", secrets: [{ name: "STRIPE_SECRET_KEY" }] } }))}`);
  const vp = { ...DESKTOP, height: 900 };
  for (const theme of ["light", "dark"]) {
    const name = `${tag}-chat-1440-${theme}`;
    await shoot(name, vp, theme, async page => {
      await openHome(page); await page.setViewportSize(vp);
      await page.getByText(TITLE, { exact: true }).first().click({ timeout: 60_000 });
      await page.getByText(/STRIPE_SECRET_KEY/).filter({ visible: true }).first().waitFor({ timeout: 60_000 });
      page.keepPointer = true; await page.mouse.move(Math.round(vp.width / 2), 6); await page.waitForTimeout(1500);
      if (await page.evaluate(() => document.documentElement.scrollWidth) > page.viewportSize().width) failures.push(`chat-secret-card: ${name} scrolls sideways`);
      const fields = await page.evaluate(() => [...document.querySelectorAll("input")].filter(i => i.getClientRects().length && i.getAttribute("aria-label") === "STRIPE_SECRET_KEY")
        .map(i => { const r = i.getBoundingClientRect(); return { type: i.type, x: r.x, y: r.y, w: r.width, h: r.height }; }));
      log(`${name}: fields ${JSON.stringify(fields)}`);
    });
  }
}
