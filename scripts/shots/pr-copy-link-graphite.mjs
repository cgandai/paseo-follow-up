// --only pr-copy-link-graphite: Copy link in a repository that ships through Graphite (Graphite's page, Copy GitHub
// URL beside it, ⌘⇧C / Ctrl+Shift+C and the pane's Copied state) and the row menu in a Graphite repository and a plain GitHub one.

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
 * example/app on Graphite (Shipping PRs): the PR page's head with Copy link and Copy GitHub URL, then Ctrl+Shift+C and
 * its toast with the clipboard read back as Graphite's page; Copy GitHub URL's copy read back as GitHub's; the row menu.
 * Then example/app back on GitHub: the same row menu with no second copy. 1440 light and dark, and a phone (no keys:
 * the head's buttons and its ⋯ menu). Logs each shot's boxes for the review marks.
 */
async function graphiteCopyShots({ shoot, call }) {
  const { PHONE, openHome } = kit;
  const boxes = {};
  const results = [];
  const url = params => `${kit.ORIGIN.replace(/\/$/, "")}/h/${kit.SERVER_ID}/plugin/follow-up/surface/prs?${new URLSearchParams({ ...params, "param.n": String(Date.now()) })}`;
  const visible = l => l.filter({ visible: true }).first();
  const button = (page, name) => visible(page.getByRole("button", { name }));
  const setWorkflow = async setting => { await call("follow.set-pr-workflow", { repo: "example/app", setting }); await call("follow.pr-inbox", { fresh: true, wait: true }); };
  const boxOf = async (page, loc) => { const b = await loc.boundingBox(); return b && { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }; };
  const open = async (page, vp, params) => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.setViewportSize(vp); await openHome(page); await page.goto(url(params));
    await (params["param.item"] ? button(page, /^Copy link/) : visible(page.locator(`[data-pr-key="${ROW}"]`))).waitFor({ timeout: 60_000 });
    await page.waitForTimeout(1200);
  };
  const clip = page => page.evaluate(() => navigator.clipboard.readText());
  const menuText = page => page.evaluate(() => [...document.querySelectorAll('[role="menu"]')].map(m => m.innerText).join("\n"));
  const rowMenu = async (page, name) => {
    const row = visible(page.locator(`[data-pr-key="${ROW}"]`));
    await row.hover(); await page.waitForTimeout(250);
    await row.click({ button: "right", position: { x: 260, y: 20 } });
    await visible(page.locator('[role="menu"]')).waitFor({ timeout: 10_000 });
    await page.waitForTimeout(400);
    const copy = await boxOf(page, visible(page.getByRole("menuitem", { name: /^Copy link/ })));
    const github = await page.getByRole("menuitem", { name: "Copy GitHub URL" }).filter({ visible: true }).count() ? await boxOf(page, visible(page.getByRole("menuitem", { name: "Copy GitHub URL" }))) : null;
    boxes[name] = { copy, github, viewport: page.viewportSize() };
    return menuText(page);
  };

  await setWorkflow("graphite");
  const MID = { width: 1440, height: 960 };
  for (const theme of ["light", "dark"]) {
    await shoot(`pr-copy-link-graphite-pane-1440-${theme}`, MID, theme, async page => {
      await open(page, MID, { "param.item": ITEM });
      boxes[`pr-copy-link-graphite-pane-1440-${theme}`] = { copy: await boxOf(page, button(page, /^Copy link/)), github: await boxOf(page, button(page, "Copy GitHub URL")), viewport: page.viewportSize() };
      const tooltip = await button(page, /^Copy link/).getAttribute("aria-label");
      results.push({ shot: `pane-1440-${theme}`, tooltip, ok: /Ctrl ⇧C|⌘⇧C/.test(tooltip ?? "") });
    });
    await shoot(`pr-copy-link-graphite-key-1440-${theme}`, MID, theme, async page => {
      await open(page, MID, { "param.item": ITEM });
      // Focus on the page, as after a click on its list, then the key.
      await visible(page.locator(`[data-pr-key="${ITEM}"]`)).focus().catch(() => undefined);
      await page.keyboard.press("Control+Shift+C");
      // With the pane open the key presses the pane's Copy link: its Copied state, no toast.
      const copied = button(page, "Link copied");
      await copied.waitFor({ timeout: 5_000 });
      const name = `pr-copy-link-graphite-key-1440-${theme}`;
      boxes[name] = { copied: await boxOf(page, copied), viewport: page.viewportSize() };
      await shoot.now(name, page, theme);
      const text = await clip(page);
      results.push({ shot: `key-1440-${theme}`, clipboard: text, ok: text === GRAPHITE });
    });
    await shoot(`pr-copy-link-graphite-github-1440-${theme}`, MID, theme, async page => {
      await open(page, MID, { "param.item": ITEM });
      await button(page, "Copy GitHub URL").click();
      await button(page, "Link copied").waitFor({ timeout: 5_000 });
      const text = await clip(page);
      results.push({ shot: `github-button-1440-${theme}`, clipboard: text, ok: text === GITHUB });
    });
    await shoot(`pr-copy-link-graphite-menu-1440-${theme}`, MID, theme, async page => {
      await open(page, MID, {});
      const text = await rowMenu(page, `pr-copy-link-graphite-menu-1440-${theme}`);
      results.push({ shot: `menu-graphite-1440-${theme}`, ok: /Copy link/.test(text) && /Copy GitHub URL/.test(text) });
    });
  }
  await shoot("pr-copy-link-graphite-pane-phone-dark", PHONE, "dark", async page => {
    await open(page, PHONE, { "param.item": ITEM });
    boxes["pr-copy-link-graphite-pane-phone-dark"] = { copy: await boxOf(page, button(page, /^Copy link/)), github: await boxOf(page, button(page, "Copy GitHub URL")), viewport: page.viewportSize() };
  });
  await shoot("pr-copy-link-graphite-menu-phone-dark", PHONE, "dark", async page => {
    await open(page, PHONE, { "param.item": ITEM });
    await button(page, /^More/).click();
    await page.waitForTimeout(600);
    const text = await page.evaluate(() => document.body.innerText);
    results.push({ shot: "menu-phone-dark", ok: /Copy GitHub URL/.test(text) });
  });

  await setWorkflow("github");
  for (const theme of ["light", "dark"]) {
    await shoot(`pr-copy-link-github-menu-1440-${theme}`, MID, theme, async page => {
      await open(page, MID, {});
      const text = await rowMenu(page, `pr-copy-link-github-menu-1440-${theme}`);
      results.push({ shot: `menu-github-1440-${theme}`, ok: /Copy link/.test(text) && !/Copy GitHub URL/.test(text) });
    });
  }
  await shoot("pr-copy-link-github-pane-phone-light", PHONE, "light", async page => {
    await open(page, PHONE, { "param.item": ITEM });
    const n = await page.getByRole("button", { name: "Copy GitHub URL" }).filter({ visible: true }).count();
    results.push({ shot: "pane-github-phone-light", ok: n === 0 });
  });
  console.log("pr-copy-link-graphite boxes", JSON.stringify(boxes));
  console.log("pr-copy-link-graphite results", JSON.stringify(results));
  const bad = results.filter(r => !r.ok);
  if (bad.length) throw new Error(`pr-copy-link-graphite: ${JSON.stringify(bad)}`);
}
