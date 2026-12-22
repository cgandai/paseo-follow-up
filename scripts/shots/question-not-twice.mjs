// --only question-not-twice (invariant 1160, a-question-never-repeats-its-title): an agent ends its turn with a
// needs_you decision whose question is short, so the question is also its title. Before the fix the card drew the
// question twice (the title, then the same words as its body); after it, the title then the context. Home's detail
// pane at 1440, light. Then a brief pointing at a question whose title is its question without the closing mark, open and
// answered in the chat (`decisionLine`, shared/brief.ts); `--question-not-twice-before` names those shots
// `before-*`, run from a checkout without the fix. Writes question-not-twice.json (the box from the title to the context). All data fictional.
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { openHomeRow } from "../ui-home.mjs";

let kit;
const rpc = (name, input) => ({ rpc: name, input });
const msg = text => ({ item: { type: "assistant_message", text } });
const SPEC = { key: "question-not-twice", title: "Retry rollout", minute: 202, prompt: "ACME-418: roll out the payment retry change." };
const ASK = "Ship the retry change today or wait for Monday?";
const CONTEXT = "The retry change is green and reviewed. Today puts it out before the weekend with two people on call; Monday gives the full team.";

const CARD = { key: "question-not-twice-card", title: "Export limits", minute: 203, prompt: "ACME-431: raise the export limit." };
const CARD_TITLE = "Raise the export limit now or after the audit";
const CARD_QUESTION = "Raise the export limit now or after the audit?";

export default {
  names: ["question-not-twice"],
  review: true,
  init: k => { kit = k; },
  states: () => [{ ...SPEC, steps: [rpc("follow.enroll", { goal: "ACME-418 Retry rollout" }), msg("The retry change is ready. One decision waits on you."),
    rpc("follow.needs-you", { kind: "decision", ask: ASK, context: CONTEXT,
      decisions: [{ question: ASK, options: [{ label: "Ship today, behind the flag", consequence: "Out today with retries off" }, { label: "Wait for Monday", consequence: "Nothing goes out until Monday" }], recommend: 0 }] })] },
  { ...CARD, steps: [rpc("follow.enroll", { goal: "ACME-431 Export limit" }), msg("The new limit is ready. One decision waits on you."),
    rpc("follow.ask-question", { title: CARD_TITLE, question: CARD_QUESTION, options: [{ letter: "A", label: "Raise it now" }, { letter: "B", label: "After the audit" }], recommend: "A" }),
    rpc("follow.needs-you", { kind: "decision", ask: "Pick when the export limit goes up", questions: ["Q1"] })] }],
  run: async ctx => { await shots(ctx); await card(ctx); },
};

async function card({ shoot, seeded, call }) {
  const { argv, openChat, until } = kit;
  const name = n => `${argv.includes("--question-not-twice-before") ? "before-" : ""}question-not-twice-${n}`;
  const { workspaceId } = seeded.workspaces.find(w => w.key === CARD.key);
  const question = async () => ((await call("follow.get", { workspaceId })).workspace.questions ?? []).find(q => q.question === CARD_QUESTION);
  const SIZE = { width: 1440, height: 960 };
  const visible = l => l.filter({ visible: true }).first();
  await shoot(name("card-open-light"), SIZE, "light", async page => {
    await openChat(page, CARD.title, CARD.prompt);
    await visible(page.getByText("After the audit", { exact: true })).waitFor({ timeout: 60_000 });
    await page.waitForTimeout(1500);
  }, { noWide: true });
  const past = async page => {
    if (!(await question())?.answer) {
      await call("follow.answer-question", { workspaceId, questionId: (await question()).id, choice: "A", action: "send" });
      await until("the question answered", async () => !!(await question())?.answer);
    }
    await openChat(page, CARD.title, CARD.prompt);
    await visible(page.getByText("Show full question")).waitFor({ timeout: 60_000 });
    // Delivered, so the before and after shots show the same state.
    await visible(page.getByText(/^Answered /)).waitFor({ timeout: 60_000 }).catch(() => kit.log("question-not-twice: the answer still reads as sending"));
    await page.waitForTimeout(1500);
  };
  await shoot(name("card-answered-light"), SIZE, "light", past, { noWide: true });
  await shoot(name("card-answered-full-light"), SIZE, "light", async page => {
    await past(page); await visible(page.getByText("Show full question")).click(); await page.waitForTimeout(1200);
  }, { noWide: true });
}

async function shots({ shoot }) {
  const { openHome, out, BASE_DESKTOP } = kit;
  const boxes = {};
  const name = "question-not-twice-1440-light";
  await shoot(name, BASE_DESKTOP, "light", async page => {
    await openHome(page); await openHomeRow(page, SPEC.title);
    await page.getByText(CONTEXT).filter({ visible: true }).first().waitFor({ timeout: 60_000 });
    // Off the row, so its hover peek closes and the pane shows whole.
    await page.mouse.move(BASE_DESKTOP.width - 5, BASE_DESKTOP.height - 5); await page.waitForTimeout(1500);
    // The pane's copies only (the sidebar and Home's list draw the title too): the right half of the window.
    const found = [];
    for (const l of [...await page.getByText(ASK, { exact: true }).all(), ...await page.getByText(CONTEXT).all()]) {
      const b = await l.boundingBox().catch(() => null);
      if (b && b.width && b.x > BASE_DESKTOP.width / 2) found.push(b);
    }
    const x = Math.min(...found.map(b => b.x)), y = Math.min(...found.map(b => b.y));
    boxes[name] = { x, y, w: Math.max(...found.map(b => b.x + b.width)) - x, h: Math.max(...found.map(b => b.y + b.height)) - y, copies: found.length - 1 };
    kit.log(`question-not-twice: ${JSON.stringify(boxes[name])}`);
  });
  await fs.writeFile(join(out, "question-not-twice.json"), JSON.stringify(boxes, null, 1));
}
