// --only open-in-terminal (invariant 1001, ask-to-run-shows-the-command): an agent can't log in to the forge itself
// and asks the developer to run one command. After: the command is needs_you's own field, drawn verbatim with Copy and
// Open in terminal on Home (phone), the side panel and the workspace tab at 1440; `terminal-*` presses Open in terminal
// and shows the new terminal tab with the command typed in, not run. `--open-in-terminal-before` seeds the shape the
// instructions asked for before (a ```sh block in context, which main draws as a code block) and names the shots
// `before-open-in-terminal-*`; run it from a checkout of main. Needs Paseo 0.21 (plugin terminals). All data fictional.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { openHomeRow } from "../ui-home.mjs";

let kit;
const rpc = (name, input) => ({ rpc: name, input });
const msg = text => ({ item: { type: "assistant_message", text } });
const ASK = "Log in to the example forge so I can push the branch";
const COMMAND = "gh auth login --hostname forge.example.com --web";
const WHY = "The saved token for forge.example.com expired, and the push needs a browser sign-in only you can do.";

export default {
  names: ["open-in-terminal"],
  review: true,
  paseo: 21,
  init: k => { kit = k; },
  states: () => {
    const before = kit.argv.includes("--open-in-terminal-before");
    return [{ key: "open-in-terminal", title: "Release notes page", minute: 202, prompt: "ACME-941: add a release notes page to the docs site.",
      steps: [rpc("follow.enroll", { goal: "ACME-941 Release notes page" }),
        msg("The page is built and committed. The push failed: the forge token expired."),
        rpc("follow.needs-you", before
          ? { kind: "action", ask: ASK, context: `${WHY} Run:\n\`\`\`sh\n${COMMAND}\n\`\`\`` }
          : { kind: "action", ask: ASK, context: WHY, command: COMMAND })] }];
  },
  run: ({ shoot, cli, out }) => shots({ shoot, cli, out }),
};

async function shots({ shoot, cli, out }) {
  const { PHONE, argv, openChat, openHome } = kit;
  const before = argv.includes("--open-in-terminal-before");
  const name = n => `${before ? "before-" : ""}open-in-terminal-${n}`;
  const spec = { title: "Release notes page", prompt: "ACME-941: add a release notes page to the docs site." };
  const view = (page, place) => page.locator(`[data-testid="follow-up-view-${place}"]`).filter({ visible: true }).first();
  const sideways = async (page, n) => { if (await page.evaluate(() => document.documentElement.scrollWidth) > page.viewportSize().width) throw new Error(`${n} scrolls sideways`); };
  const openPanel = async page => {
    await openChat(page, spec.title, spec.prompt);
    await page.keyboard.press("Control+k"); await page.keyboard.type("Follow-up: open in the side panel");
    await page.getByText("Follow-up: open in the side panel").first().waitFor(); await page.keyboard.press("Enter");
    await view(page, "panel").waitFor({ timeout: 60_000 }); await page.getByText(ASK).filter({ visible: true }).first().waitFor({ timeout: 60_000 });
  };
  for (const theme of ["light", "dark"]) {
    await shoot(name(`panel-${theme}`), { width: 1440, height: 1000 }, theme, async page => {
      await openPanel(page);
      await page.mouse.move(1200, 980); await page.waitForTimeout(1500); await sideways(page, "panel");
    });
    await shoot(name(`tab-1440-${theme}`), { width: 1440, height: 1000 }, theme, async page => {
      await openChat(page, spec.title, spec.prompt);
      await page.getByRole("button", { name: "Follow-up", exact: true }).last().click();
      await view(page, "tab").waitFor({ timeout: 60_000 }); await page.getByText(ASK).filter({ visible: true }).first().waitFor({ timeout: 60_000 });
      await page.mouse.move(1200, 980); await page.waitForTimeout(1500); await sideways(page, "tab");
    });
    await shoot(name(`phone-${theme}`), { ...PHONE, height: 1100 }, theme, async page => {
      await openHome(page); await page.setViewportSize({ ...PHONE, height: 1100 }); await openHomeRow(page, spec.title);
      await page.getByText(ASK).filter({ visible: true }).first().waitFor({ timeout: 60_000 });
      await page.waitForTimeout(1500); await sideways(page, "phone");
    });
  }
  if (before) return;
  // Open in terminal from the side panel: a new terminal tab with the command typed in and focused, not run.
  await shoot(name("terminal-dark"), { width: 1440, height: 1000 }, "dark", async page => {
    await openPanel(page);
    await page.getByRole("button", { name: "Open in terminal" }).filter({ visible: true }).first().click();
    await page.waitForTimeout(3000);
    // What the daemon's terminal holds (a headless browser doesn't paint the terminal's canvas): the command on the
    // prompt line and nothing after it, so nothing ran. Written beside the shots with the prompt replaced by a fictional
    // one (it names the machine's user and host).
    const listed = (await cli("terminal", "ls", "--all")) ?? [];
    const mine = listed.filter(t => t.name === "Command from agent").at(-1);
    if (!mine) throw new Error("Open in terminal made no terminal");
    const lines = ((await cli("terminal", "capture", "-S", mine.id)).lines ?? []).join("\n").replace(/\n+$/, "");
    const flat = lines.replace(/\n/g, "");
    if (!flat.includes(COMMAND)) throw new Error(`the terminal doesn't hold the command: ${flat.slice(-200)}`);
    if (!flat.trimEnd().endsWith(COMMAND)) throw new Error("something ran after the command was typed");
    writeFileSync(join(out, "open-in-terminal-terminal-capture.txt"), `${lines.replace(/^[^\n]*?\$ /, "dev@acme:~/app$ ")}\n`);
    if (await page.getByText("Couldn't open a terminal").filter({ visible: true }).count()) throw new Error("Open in terminal failed");
  });
}
