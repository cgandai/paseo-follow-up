// --only pr-copy-link-graphite: Copy Graphite link in a repository that ships through Graphite (the head's one copy
// button, ⌘⇧C / Ctrl+Shift+C and its Copied state, the keys sheet, Copy GitHub link in the ⋯ menus) and Copy link in a
// plain GitHub one.

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
let kit;

export default {
  names: ["pr-copy-link-graphite"],
  review: true,
  traits: ["pr-stats", "prs-api"],
  init: k => { kit = k; },
  run: ({ shoot, call }) => graphiteCopyShots({ shoot, call }),
};

const ITEM = "example/app#2201";
/** A list row in example/app (Ready to merge), for the row menu. */
const ROW = "example/app#2205";
const GRAPHITE = "https://app.graphite.com/github/pr/example/app/2201";
const GITHUB = "https://github.com/example/app/pull/2201";

/**
 * example/app on Graphite (Shipping PRs): the PR page's head with its one copy button, Copy Graphite link, then
 * Ctrl+Shift+C and its Copied state with the clipboard read back as Graphite's page; the keys sheet; the pane's ⋯ menu
 * with Copy GitHub link, its copy read back as GitHub's; the row menu. Then example/app back on GitHub: Copy link and no
 * second copy. 1440 light and dark, and a phone (no keys: the head's button and its ⋯ menu). Logs each shot's boxes.
 */
async function graphiteCopyShots({ shoot, call }) {
  const { PHONE, openHome } = kit;
  const boxes = {};
  const results = [];
  const url = params => `${kit.ORIGIN.replace(/\/$/, "")}/h/${kit.SERVER_ID}/plugin/follow-up/surface/prs?${new URLSearchParams({ ...params, "param.n": String(Date.now()) })}`;
  const visible = l => l.filter({ visible: true }).first();
  const button = (page, name) => visible(page.getByRole("button", { name }));
  const item = (page, name) => visible(page.getByRole("menuitem", { name }));
  const count = (l) => l.filter({ visible: true }).count();
  const setWorkflow = async setting => { await call("follow.set-pr-workflow", { repo: "example/app", setting }); await call("follow.pr-inbox", { fresh: true, wait: true }); };
  const boxOf = async (page, loc) => { const b = await loc.boundingBox(); return b && { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }; };
  const COPY = /^Copy (Graphite )?link/;
  const open = async (page, vp, params) => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.setViewportSize(vp); await openHome(page); await page.goto(url(params));
    await (params["param.item"] ? button(page, COPY) : visible(page.locator(`[data-pr-key="${ROW}"]`))).waitFor({ timeout: 60_000 });
    await page.waitForTimeout(1200);
  };
  const clip = page => page.evaluate(() => navigator.clipboard.readText());
  const menuText = page => page.evaluate(() => [...document.querySelectorAll('[role="menu"]')].map(m => m.innerText).join("\n"));
  const menuBoxes = async page => ({
    copy: await boxOf(page, item(page, COPY)),
    github: await count(page.getByRole("menuitem", { name: "Copy GitHub link" })) ? await boxOf(page, item(page, "Copy GitHub link")) : null,
  });
  const rowMenu = async (page, name) => {
    const row = visible(page.locator(`[data-pr-key="${ROW}"]`));
    await row.hover(); await page.waitForTimeout(250);
    await row.click({ button: "right", position: { x: 260, y: 20 } });
    await visible(page.locator('[role="menu"]')).waitFor({ timeout: 10_000 });
    await page.waitForTimeout(400);
    boxes[name] = { ...await menuBoxes(page), viewport: page.viewportSize() };
    return menuText(page);
  };
  /** The pane head's ⋯ (More for #N), not a list row's. */
  const paneMore = page => visible(page.getByTestId("follow-up-pr-pane").getByRole("button", { name: /^More for/ }));
  const headCopies = page => count(page.getByTestId("follow-up-pr-pane").getByRole("button", { name: /^Copy/ }));

  await setWorkflow("graphite");
  const MID = { width: 1440, height: 960 };
  for (const theme of ["light", "dark"]) {
    await shoot(`pr-copy-link-graphite-pane-1440-${theme}`, MID, theme, async page => {
      await open(page, MID, { "param.item": ITEM });
      const copy = button(page, /^Copy Graphite link/);
      boxes[`pr-copy-link-graphite-pane-1440-${theme}`] = { copy: await boxOf(page, copy), viewport: page.viewportSize() };
      const tooltip = await copy.getAttribute("aria-label");
      const n = await headCopies(page);
      results.push({ shot: `pane-1440-${theme}`, tooltip, copies: n, ok: /^Copy Graphite link \((Ctrl ⇧C|⌘⇧C)\)$/.test(tooltip ?? "") && n === 1 });
    });
    await shoot(`pr-copy-link-graphite-key-1440-${theme}`, MID, theme, async page => {
      await open(page, MID, { "param.item": ITEM });
      // Focus on the page, as after a click on its list, then the key.
      await visible(page.locator(`[data-pr-key="${ITEM}"]`)).focus().catch(() => undefined);
      await page.keyboard.press("Control+Shift+C");
      // With the pane open the key presses the pane's copy button: its Copied state, no toast.
      const copied = button(page, "Link copied");
      await copied.waitFor({ timeout: 5_000 });
      const name = `pr-copy-link-graphite-key-1440-${theme}`;
      boxes[name] = { copied: await boxOf(page, copied), viewport: page.viewportSize() };
      await shoot.now(name, page, theme);
      const text = await clip(page);
      results.push({ shot: `key-1440-${theme}`, clipboard: text, ok: text === GRAPHITE });
    });
    await shoot(`pr-copy-link-graphite-keys-1440-${theme}`, MID, theme, async page => {
      await open(page, MID, { "param.item": ITEM });
      await visible(page.locator(`[data-pr-key="${ITEM}"]`)).focus().catch(() => undefined);
      await page.keyboard.press("s");
      const line = visible(page.getByText("Copy Graphite link", { exact: true }));
      await line.waitFor({ timeout: 5_000 });
      await page.waitForTimeout(300);
      const name = `pr-copy-link-graphite-keys-1440-${theme}`;
      boxes[name] = { key: await boxOf(page, line), viewport: page.viewportSize() };
      await shoot.now(name, page, theme);
      results.push({ shot: `keys-1440-${theme}`, ok: true });
    });
    await shoot(`pr-copy-link-graphite-panemenu-1440-${theme}`, MID, theme, async page => {
      await open(page, MID, { "param.item": ITEM });
      await paneMore(page).click();
      await visible(page.locator('[role="menu"]')).waitFor({ timeout: 10_000 });
      await page.waitForTimeout(400);
      const name = `pr-copy-link-graphite-panemenu-1440-${theme}`;
      boxes[name] = { ...await menuBoxes(page), more: await boxOf(page, paneMore(page)), viewport: page.viewportSize() };
      await shoot.now(name, page, theme);
      await item(page, "Copy GitHub link").click();
      await page.waitForTimeout(600);
      const text = await clip(page);
      results.push({ shot: `panemenu-1440-${theme}`, clipboard: text, ok: text === GITHUB });
    });
    await shoot(`pr-copy-link-graphite-menu-1440-${theme}`, MID, theme, async page => {
      await open(page, MID, {});
      const text = await rowMenu(page, `pr-copy-link-graphite-menu-1440-${theme}`);
      results.push({ shot: `menu-graphite-1440-${theme}`, ok: /Copy Graphite link/.test(text) && /Copy GitHub link/.test(text) && !/Copy link/.test(text) });
    });
  }
  await shoot("pr-copy-link-graphite-pane-phone-dark", PHONE, "dark", async page => {
    await open(page, PHONE, { "param.item": ITEM });
    const n = await count(page.getByRole("button", { name: /^Copy/ }));
    boxes["pr-copy-link-graphite-pane-phone-dark"] = { copy: await boxOf(page, button(page, /^Copy Graphite link/)), viewport: page.viewportSize() };
    results.push({ shot: "pane-phone-dark", copies: n, ok: n === 1 });
  });
  await shoot("pr-copy-link-graphite-menu-phone-dark", PHONE, "dark", async page => {
    await open(page, PHONE, { "param.item": ITEM });
    await button(page, /^More/).click();
    await page.waitForTimeout(600);
    const name = "pr-copy-link-graphite-menu-phone-dark";
    const github = visible(page.getByText("Copy GitHub link", { exact: true }));
    boxes[name] = { copy: await boxOf(page, visible(page.getByText("Copy Graphite link", { exact: true }))), github: await boxOf(page, github), viewport: page.viewportSize() };
    const text = await page.evaluate(() => document.body.innerText);
    results.push({ shot: "menu-phone-dark", ok: /Copy GitHub link/.test(text) });
  });

  await setWorkflow("github");
  for (const theme of ["light", "dark"]) {
    await shoot(`pr-copy-link-github-menu-1440-${theme}`, MID, theme, async page => {
      await open(page, MID, {});
      const text = await rowMenu(page, `pr-copy-link-github-menu-1440-${theme}`);
      results.push({ shot: `menu-github-1440-${theme}`, ok: /Copy link/.test(text) && !/Copy GitHub link|Copy Graphite link/.test(text) });
    });
  }
  await shoot("pr-copy-link-github-pane-phone-light", PHONE, "light", async page => {
    await open(page, PHONE, { "param.item": ITEM });
    const n = await count(page.getByRole("button", { name: /^Copy link/ }));
    const g = await count(page.getByRole("button", { name: /^Copy G/ }));
    results.push({ shot: "pane-github-phone-light", ok: n === 1 && g === 0 });
  });
  console.log("pr-copy-link-graphite boxes", JSON.stringify(boxes));
  console.log("pr-copy-link-graphite results", JSON.stringify(results));
  const bad = results.filter(r => !r.ok);
  if (bad.length) throw new Error(`pr-copy-link-graphite: ${JSON.stringify(bad)}`);
}
