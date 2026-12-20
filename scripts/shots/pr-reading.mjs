// --only pr-reading (invariant 479, text-follows-paseo-sizes): a PR's description reads at Paseo's Content size.
import * as fs from "node:fs/promises";
import { join } from "node:path";

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
let kit;

export default {
  names: ["pr-reading"],
  review: true,
  traits: ["pr-stats", "prs-api"],
  init: k => { kit = k; },
  run: ({ shoot, call }) => prReadingShots({ shoot, call }),
};

/**
 * pr-reading: #2205's pane (paragraphs, a table, a task list, nested bullets and a code block) at 1440 and 1920, light
 * and dark, and on a phone. Records the description's paragraph and bullet font sizes and the DESCRIPTION label's in
 * pr-reading.json: the words at the reading size (15 at the default, more with `--content-size`), the label on
 * Interface. No sideways scroll.
 */
async function prReadingShots({ shoot, call }) {
  const { PHONE, fail, openHome, out } = kit;
  const results = [];
  const content = kit.arg("--content-size") ? Number(kit.arg("--content-size")) : null;
  const title = "Cache the plan lookup per request";
  const url = (params = {}) => `${kit.ORIGIN.replace(/\/$/, "")}/h/${kit.SERVER_ID}/plugin/follow-up/surface/prs?${new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k, v]) => [`param.${k}`, v])), "param.n": String(Date.now()) })}`;
  const visible = l => l.filter({ visible: true }).first();
  const view = await call("follow.pr-inbox", { fresh: true, wait: true });
  for (const p of view.prs ?? []) await call("follow.pr-seen", { key: `${p.repo}#${p.number}`, updatedAt: p.updatedAt });
  const open = async (page, vp, phone) => {
    await page.setViewportSize(vp); await openHome(page);
    if (phone) await page.goto(url({ item: "example/app#2205" }));
    else {
      await page.goto(url());
      await visible(page.getByRole("button", { name: new RegExp(title) })).click();
    }
    await visible(page.getByText("then a tenth of the teams")).waitFor({ timeout: 60_000 });
    await page.waitForTimeout(900);
  };
  const sizes = page => page.evaluate(() => {
    const pane = [...document.querySelectorAll('[data-testid="follow-up-pr-pane"]')].find(el => el.getBoundingClientRect().width > 0) ?? document.body;
    const size = words => {
      const el = [...pane.querySelectorAll("div, span")].filter(e => e.getBoundingClientRect().width > 0 && (e.textContent ?? "").includes(words)).at(-1);
      return el ? parseFloat(getComputedStyle(el).fontSize) : null;
    };
    return { paragraph: size("Plan lookups hit the database"), bullet: size("then a tenth of the teams"), code: size("plan-cache:warm"), label: size("Description"),
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1 };
  });
  const MID = { width: 1440, height: 900 }; const WIDE = { width: 1920, height: 1080 };
  const shots = content ? [["1440", MID, "light"]] : [["1440", MID, "light"], ["1440", MID, "dark"], ["1920", WIDE, "light"], ["1920", WIDE, "dark"], ["phone", PHONE, "dark"]];
  for (const [size, vp, theme] of shots) {
    const name = `pr-reading-${size}-${theme}${content ? `-content${content}` : ""}`;
    await shoot(name, vp, theme, async page => {
      await open(page, vp, size === "phone");
      const s = await sizes(page);
      // The reading size: 16 on the phone (only shot without --content-size), 15 on desktop, or the raised Content size.
      const expected = size === "phone" ? 16 : (content ?? 15);
      results.push({ shot: name, ...s, expected, ok: s.paragraph === expected && s.bullet === expected && !s.overflow });
    });
  }
  await fs.writeFile(join(out, "pr-reading.json"), JSON.stringify(results, null, 2));
  const bad = results.filter(r => !r.ok);
  if (bad.length) fail(`pr-reading: ${JSON.stringify(bad)}`);
}
