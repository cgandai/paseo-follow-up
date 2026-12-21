// --only pr-copy-key-toast: ⌘⇧C / Ctrl+Shift+C on the Pull requests page says what it copied in a toast. With a PR open
// in a repository that ships through Graphite: "Graphite link to #2201 copied" and the pane's button in its Copied state;
// on the cursor's row with no pane, in a plain GitHub repository: "Link to #… copied". 1440 light and dark. A phone has
// no page keys (the button's tap keeps its own Copied state, no toast): shot once for the record.

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
let kit;

export default {
  names: ["pr-copy-key-toast"],
  review: true,
  traits: ["pr-stats", "prs-api"],
  init: k => { kit = k; },
  run: ({ shoot, call }) => copyKeyToastShots({ shoot, call }),
};

const ITEM = "example/app#2201";
const GRAPHITE = "https://app.graphite.com/github/pr/example/app/2201";

async function copyKeyToastShots({ shoot, call }) {
  const { PHONE, openHome } = kit;
  const boxes = {};
  const results = [];
  const url = params => `${kit.ORIGIN.replace(/\/$/, "")}/h/${kit.SERVER_ID}/plugin/follow-up/surface/prs?${new URLSearchParams({ ...params, "param.n": String(Date.now()) })}`;
  const visible = l => l.filter({ visible: true }).first();
  const button = (page, name) => visible(page.getByRole("button", { name }));
  const setWorkflow = async setting => { await call("follow.set-pr-workflow", { repo: "example/app", setting }); await call("follow.pr-inbox", { fresh: true, wait: true }); };
  const boxOf = async loc => { const b = await loc.boundingBox(); return b && { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }; };
  const open = async (page, vp, params, ready) => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.setViewportSize(vp); await openHome(page); await page.goto(url(params));
    await ready(page).waitFor({ timeout: 60_000 });
    await page.waitForTimeout(1200);
  };
  const clip = page => page.evaluate(() => navigator.clipboard.readText());
  const MID = { width: 1440, height: 960 };

  await setWorkflow("graphite");
  for (const theme of ["light", "dark"]) {
    const name = `pr-copy-key-toast-pane-1440-${theme}`;
    await shoot(name, MID, theme, async page => {
      await open(page, MID, { "param.item": ITEM }, p => button(p, /^Copy Graphite link/));
      await visible(page.locator(`[data-pr-key="${ITEM}"]`)).focus().catch(() => undefined);
      await page.keyboard.press("Control+Shift+C");
      const toast = visible(page.getByText("Graphite link to #2201 copied", { exact: true }));
      await toast.waitFor({ timeout: 5_000 });
      const copied = button(page, "Link copied");
      await copied.waitFor({ timeout: 5_000 });
      await page.waitForTimeout(250);
      boxes[name] = { toast: await boxOf(toast), copied: await boxOf(copied), viewport: page.viewportSize() };
      await shoot.now(name, page, theme);
      const text = await clip(page);
      results.push({ shot: name, clipboard: text, ok: text === GRAPHITE });
    });
  }

  await setWorkflow("github");
  for (const theme of ["light", "dark"]) {
    const name = `pr-copy-key-toast-row-1440-${theme}`;
    await shoot(name, MID, theme, async page => {
      await open(page, MID, {}, p => visible(p.locator("[data-pr-key]")));
      // J puts the cursor on the first row; the key copies that row's link.
      await page.keyboard.press("j");
      await page.waitForTimeout(300);
      const key = await page.evaluate(() => document.activeElement?.closest("[data-pr-key]")?.getAttribute("data-pr-key")
        ?? document.querySelector("[data-pr-key][aria-selected=true], [data-pr-key][aria-current]")?.getAttribute("data-pr-key") ?? null);
      await page.keyboard.press("Control+Shift+C");
      const toast = visible(page.getByText(/^Link to #\d+ copied$/));
      await toast.waitFor({ timeout: 5_000 });
      await page.waitForTimeout(250);
      const said = await toast.innerText();
      const row = key ? visible(page.locator(`[data-pr-key="${key}"]`)) : null;
      boxes[name] = { toast: await boxOf(toast), row: row ? await boxOf(row) : null, viewport: page.viewportSize() };
      await shoot.now(name, page, theme);
      const text = await clip(page);
      const n = said.match(/#(\d+)/)?.[1];
      results.push({ shot: name, said, key, clipboard: text, ok: !!n && text.endsWith(`/pull/${n}`) && (!key || key.endsWith(`#${n}`)) });
    });
  }

  const phone = "pr-copy-key-toast-pane-phone-dark";
  await shoot(phone, PHONE, "dark", async page => {
    await open(page, PHONE, { "param.item": ITEM }, p => button(p, /^Copy link/));
    await button(page, /^Copy link/).click();
    const copied = button(page, "Link copied");
    await copied.waitFor({ timeout: 5_000 });
    await page.waitForTimeout(250);
    const toasts = await page.getByText(/link to #\d+ copied$/i).filter({ visible: true }).count();
    boxes[phone] = { copied: await boxOf(copied), viewport: page.viewportSize() };
    await shoot.now(phone, page, "dark");
    results.push({ shot: phone, toasts, ok: toasts === 0 });
  });

  console.log("pr-copy-key-toast boxes", JSON.stringify(boxes));
  console.log("pr-copy-key-toast results", JSON.stringify(results));
  const bad = results.filter(r => !r.ok);
  if (bad.length) throw new Error(`pr-copy-key-toast: ${JSON.stringify(bad)}`);
}
