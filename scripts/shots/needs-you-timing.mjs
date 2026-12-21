// --only needs-you-timing (invariant an-ask-action-shows-at-the-click): click-to-gone for each action on a Needs-you
// card, measured in the page (performance.now, checked every frame from the click): Done on an agent's Action card,
// an option sent on a one-question card, a partial Send on a two-question card, and the card's x. For each it records
// when the clicked card changes and when the sidebar's Needs-you count drops. Writes needs-you-timing.json next to
// the shots; `--needs-you-timing-tag <name>` names the run (before/after). All data fictional.
import * as fs from "node:fs/promises";
import { clickTop } from "../ui-home.mjs";
import { join } from "node:path";

let kit;
const rpc = (name, input) => ({ rpc: name, input });
const msg = text => ({ item: { type: "assistant_message", text } });
const SPECS = [
  { key: "nyt-done", title: "Release note", prompt: "ACME-501: write the release note.", ask: "Post the release note in the team channel",
    steps: [rpc("follow.needs-you", { kind: "action", ask: "Post the release note in the team channel" })] },
  { key: "nyt-pick", title: "Retry window", prompt: "ACME-502: tune the retry window.", ask: "How long should retries run?",
    steps: [rpc("follow.needs-you", { kind: "decision", ask: "Pick the retry window", decisions: [{ question: "How long should retries run?", options: [{ label: "Thirty seconds" }, { label: "Two minutes" }], recommend: 0 }] })] },
  { key: "nyt-partial", title: "Cache store", prompt: "ACME-503: pick the cache store.", ask: "Two calls on the cache store",
    steps: [rpc("follow.needs-you", { kind: "decision", ask: "Two calls on the cache store", decisions: [
      { question: "Which store backs it?", options: [{ label: "In memory" }, { label: "On disk" }], recommend: 0 },
      { question: "When does it ship?", options: [{ label: "Next beta" }, { label: "Later" }], recommend: 0 }] })] },
  { key: "nyt-dismiss", title: "Old flag", prompt: "ACME-504: remove the old flag.", ask: "Confirm the old flag can go",
    steps: [rpc("follow.needs-you", { kind: "action", ask: "Confirm the old flag can go" })] },
];

export default {
  names: ["needs-you-timing"],
  review: true,
  init: k => { kit = k; },
  states: () => SPECS.map((s, i) => ({ key: s.key, title: s.title, minute: 210 + i, prompt: s.prompt,
    steps: [rpc("follow.enroll", { goal: s.title }), msg("Something waits on you."), ...s.steps] })),
  run: ({ shoot, out }) => shots({ shoot, out }),
};

/** Arms the page: from the next click, the first frame each condition holds, in ms after the click. */
const arm = (page, ask, question) => page.evaluate(({ ask, question }) => {
  const count = () => document.querySelector('[data-testid="follow-up-corner-count"]')?.textContent ?? "";
  const card = () => [...document.querySelectorAll(`[aria-label^="Needs you: ${ask}"]`)].find(el => el.getClientRects().length);
  const start = { count: count() };
  const t = { start: start.count };
  window.__nyt = t;
  document.addEventListener("click", () => {
    t.click = performance.now();
    const tick = () => {
      const now = performance.now() - t.click;
      const c = card();
      if (t.card == null && (!c || (question && !c.textContent.includes(question)))) t.card = Math.round(now);
      if (t.count == null && count() !== start.count) { t.count = Math.round(now); t.end = count(); }
      if ((t.card == null || t.count == null) && now < 20_000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, { capture: true, once: true });
}, { ask, question });

async function shots({ shoot, out }) {
  const { argv, openChat } = kit;
  const tagAt = argv.indexOf("--needs-you-timing-tag");
  const tag = tagAt >= 0 ? argv[tagAt + 1] : "run";
  const results = {};
  const visible = l => l.filter({ visible: true }).first();
  const measure = async (page, name) => {
    await page.waitForFunction(() => { const t = window.__nyt; return t && t.click != null && t.card != null && (t.count != null || performance.now() - t.click > 20_000); }, null, { timeout: 30_000 }).catch(() => undefined);
    results[name] = await page.evaluate(() => { const t = window.__nyt; return { cardMs: t.card ?? null, countMs: t.count ?? null, count: `${t.start} -> ${t.end ?? t.start}` }; });
  };
  const open = async (page, s) => {
    await openChat(page, s.title, s.prompt);
    const card = visible(page.locator(`[aria-label^="Needs you: ${s.ask}"]`));
    await card.waitFor({ timeout: 60_000 });
    await card.evaluate(el => el.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(1500);
    return card;
  };
  const viewport = { width: 1440, height: 960 };
  const spec = key => SPECS.find(s => s.key === key);
  await shoot(`nyt-${tag}-done`, viewport, "light", async page => {
    const s = spec("nyt-done"); const card = await open(page, s);
    await arm(page, s.ask, null);
    await visible(card.getByRole("button", { name: /^Done/ })).click();
    await measure(page, "done");
  }, { noWide: true });
  await shoot(`nyt-${tag}-pick`, viewport, "light", async page => {
    const s = spec("nyt-pick"); const card = await open(page, s);
    await visible(card.getByText("Two minutes", { exact: true })).click();
    await arm(page, s.ask, null);
    // Paseo draws a covered second copy of the card; clickTop clicks the one on top.
    await clickTop(page.getByText("Send to agent", { exact: true }));
    await measure(page, "option");
  }, { noWide: true });
  await shoot(`nyt-${tag}-partial`, viewport, "light", async page => {
    const s = spec("nyt-partial"); const card = await open(page, s);
    await visible(card.getByText("On disk", { exact: true })).click();
    await arm(page, s.ask, "Which store backs it?");
    await visible(card.getByRole("button", { name: /^Send 1 of 2/ })).click();
    await measure(page, "partial");
  }, { noWide: true });
  await shoot(`nyt-${tag}-dismiss`, viewport, "light", async page => {
    const s = spec("nyt-dismiss"); const card = await open(page, s);
    // The x shows while the card is hovered (RevealScope), and its first click arms Keep / Remove: the timer starts on
    // Remove, the click that removes.
    await card.hover();
    const x = visible(card.getByRole("button", { name: /^Remove the agent's ask:/ }));
    await x.waitFor({ timeout: 10_000 });
    await x.click();
    const remove = visible(card.getByRole("button", { name: "Remove the agent's ask", exact: true }));
    await remove.waitFor({ timeout: 10_000 });
    await arm(page, s.ask, null);
    await remove.click();
    await measure(page, "dismiss");
  }, { noWide: true });
  await fs.writeFile(join(out, `needs-you-timing-${tag}.json`), JSON.stringify(results, null, 2));
  console.log(`[needs-you-timing] ${tag}: ${JSON.stringify(results)}`);
}
