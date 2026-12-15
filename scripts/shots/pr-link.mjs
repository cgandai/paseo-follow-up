// --only pr-link: moved from scripts/screenshots.mjs (one file per scene, AGENTS.md "Screenshots and the gallery").
import * as fs from "node:fs/promises";
import { openHomeRow } from "../ui-home.mjs";

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
let kit;

export default {
  names: ["pr-link"],
  review: true,
  traits: ["reviewer-ravi"],
  init: k => { kit = k; },
  run: ({ shoot, billing }) => prLinkShots({ shoot, billing }),
};

async function prLinkShots({ shoot, billing }) {
  const { DESKTOP, PHONE, REVIEW_MODE_STATES, WORKSPACES, clockFile, openChat, openHome, setDaemonClock, until } = kit;
  const rows = [
    // Billing's #143 sits on #142, whose checks fail, so it has no Merge row (one Merge per ready stack): Search filters' #151.
    { key: "merge", title: "Search filters", prompt: WORKSPACES.find(w => w.key === "search").prompt, link: "Open pull request #151" },
    { key: "reviewers", title: REVIEW_MODE_STATES[0].title, prompt: REVIEW_MODE_STATES[0].prompt, link: "Open pull request #246" },
  ];
  const stepClock = async ms => { const c = JSON.parse(await fs.readFile(clockFile, "utf8")); await setDaemonClock(Math.round(c.fake + (Date.now() - c.real) * c.rate) + ms); };
  const runningNotFinished = async label => {
    await stepClock(5_000);
    let row = null;
    await until(`${label}: Webhook signatures working, not finished`, async () => {
      row = (await call("follow.inbox-list", {})).rows.find(r => r.agentId === w.agentId);
      return row?.status === "running" && !row.needs?.reasons.some(r => r.reason === "finished");
    }, { tries: 120, every: 500 }).catch(error => { throw new Error(`${error.message}: ${JSON.stringify({ status: row?.status, turnStartedAt: row?.turnStartedAt, needs: row?.needs, brief: row?.brief && { kind: row.brief.kind, source: row.brief.source, state: row.brief.state } })}`); });
  };

  const TALL = { width: DESKTOP.width, height: 1300 };
  for (const r of rows) for (const theme of ["light", "dark"]) {
    // The row may sit below the fold on a phone: bring it on screen.
    const settle = async page => { const link = page.getByRole("link", { name: r.link }).filter({ visible: true }).first(); await link.waitFor(); await link.scrollIntoViewIfNeeded(); };
    await shoot(`pl-${r.key}-panel-${theme}`, TALL, theme, async page => {
      await page.setViewportSize(TALL); await openChat(page, r.title, r.prompt);
      await page.getByRole("button", { name: "Follow-up", exact: true }).last().click(); await settle(page);
    });
    await shoot(`pl-${r.key}-home-phone-${theme}`, PHONE, theme, async page => { await openHome(page); await page.setViewportSize(PHONE); await openHomeRow(page, r.title); await settle(page); });
  }
}
