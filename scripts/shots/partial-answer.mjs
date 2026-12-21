// --only partial-answer (invariant 1140, an-answered-question-leaves-the-card): an agent's needs_you decision card holds two
// questions ("0 of 2 picked", one Send). The developer picks question 1 only and presses "Send 1 of 2". Before the fix
// the answer was recorded but question 1 stayed in the card and the header read "0 of 2 picked"; after it, question 1
// leaves the card at once and question 2 reads as a one-question card. `--partial-answer-before` names the shots
// `before-partial-answer-*`; run it from a checkout of main with this file copied in. All data fictional.
import { openHomeRow } from "../ui-home.mjs";

let kit;
const rpc = (name, input) => ({ rpc: name, input });
const msg = text => ({ item: { type: "assistant_message", text } });
const TITLE = "Cache rollout";
const PROMPT = "ACME-412: roll out the response cache.";
const ASK = "Two calls on the cache rollout";
const Q1 = "Which store backs the cache?";
const Q2 = "When does it turn on?";

export default {
  names: ["partial-answer"],
  review: true,
  init: k => { kit = k; },
  states: () => [{ key: "partial-answer", title: TITLE, minute: 202, prompt: PROMPT,
    steps: [rpc("follow.enroll", { goal: "ACME-412 Response cache" }),
      msg("The cache layer is in. Two calls wait on you."),
      rpc("follow.needs-you", { kind: "decision", ask: ASK, decisions: [
        { question: Q1, options: [{ label: "In memory" }, { label: "On disk" }, { label: "Both, memory first" }], recommend: 0 },
        { question: Q2, options: [{ label: "Next beta" }, { label: "Behind a switch" }, { label: "After the load test" }], recommend: 1 }] })] }],
  run: ({ shoot, seeded, call }) => shots({ shoot, seeded, call }),
};

async function shots({ shoot, seeded, call }) {
  const { PHONE, argv, openChat, openHome, until } = kit;
  const before = argv.includes("--partial-answer-before");
  const name = n => `${before ? "before-" : ""}partial-answer-${n}`;
  const ws = seeded.workspaces.find(w => w.key === "partial-answer");
  const TALL = { width: 1440, height: 960 };
  const visible = l => l.filter({ visible: true }).first();
  // Titled by the ask while both questions are open; by question 2 once question 1 is answered (a one-question card).
  const card = page => visible(page.locator(`[aria-label^="Needs you: ${ASK}"], [aria-label^="Needs you: ${Q2}"]`));
  const sideways = async (page, n) => { if (await page.evaluate(() => document.documentElement.scrollWidth) > page.viewportSize().width) throw new Error(`${n} scrolls sideways`); };
  const answered = async () => { const w = (await call("follow.get", { workspaceId: ws.workspaceId })).workspace; return (w.questions ?? []).find(q => q.question === Q1)?.answer ?? null; };
  // The after-send shots answer question 1 themselves when "sent-light" didn't run first (a --shot filter skips it), the
  // same answer the card sends ("On disk", B), so each renders the answered card on its own.
  const answerQ1 = async () => {
    if (await answered()) return;
    const q = ((await call("follow.get", { workspaceId: ws.workspaceId })).workspace.questions ?? []).find(x => x.question === Q1);
    await call("follow.answer-question", { workspaceId: ws.workspaceId, questionId: q.id, choice: "B", action: "send" });
    await until("question 1 answered", async () => !!(await answered()));
  };
  const chat = async page => {
    await openChat(page, TITLE, PROMPT);
    await card(page).waitFor({ timeout: 60_000 });
    await visible(card(page).getByText(Q2)).waitFor({ timeout: 30_000 });
    await card(page).evaluate(el => el.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(1200);
  };
  // 1. The card as asked: two questions, "0 of 2 picked".
  await shoot(name("asked-light"), TALL, "light", async page => { await chat(page); await sideways(page, "chat"); });
  // 2. Question 1 picked, question 2 skipped: the Send bar reads "Send 1 of 2". Then the send (once: it answers Q1).
  await shoot(name("picked-light"), TALL, "light", async page => {
    await chat(page);
    await visible(card(page).getByText("On disk", { exact: true })).click();
    await visible(card(page).getByRole("button", { name: /^Send 1 of 2/ })).waitFor({ timeout: 10_000 });
    await page.waitForTimeout(600);
  }, { noWide: true });
  await shoot(name("sent-light"), TALL, "light", async page => {
    await chat(page);
    if (!(await visible(card(page).getByRole("button", { name: /^Send 1 of 2/ })).count())) await visible(card(page).getByText("On disk", { exact: true })).click();
    await visible(card(page).getByRole("button", { name: /^Send 1 of 2/ })).click();
    await until("question 1 answered", async () => !!(await answered()));
    await page.waitForTimeout(2500);
    await sideways(page, "chat");
  }, { noWide: true });
  // 3. After the send, on the other surfaces and themes: the chat dark, Home's pane on a phone.
  await shoot(name("sent-dark"), TALL, "dark", async page => {
    await answerQ1(); await chat(page);
    // Answered before the page loaded: question 1 leaves the card once the list lands (the card follows the store).
    await until("question 1 leaves the card", async () => !(await card(page).getByText(Q1, { exact: true }).filter({ visible: true }).count()));
    await page.waitForTimeout(800);
  });
  for (const theme of ["light", "dark"]) {
    await shoot(name(`sent-phone-${theme}`), { ...PHONE, height: 1100 }, theme, async page => {
      await answerQ1(); await openHome(page); await page.setViewportSize({ ...PHONE, height: 1100 }); await openHomeRow(page, TITLE);
      await visible(page.getByText(Q2)).waitFor({ timeout: 60_000 });
      await visible(page.getByText(Q2)).evaluate(el => el.scrollIntoView({ block: "center" }));
      await page.waitForTimeout(1500); await sideways(page, "phone");
    });
  }
}
