// --only corner-count: a count on a one-row button never covers the button's icon (invariant 1097, a-count-never-covers-its-icon).

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
let kit;

export default {
  names: ["corner-count"],
  review: true,
  paseo: 16,
  // The fake GitHub's Pull requests page, so Pull requests has PRs waiting for review and its button a count.
  traits: ["prs-api"],
  init: k => { kit = k; },
  run: ({ shoot, call, seeded, out }) => cornerCountShots({ shoot, call, seeded, out }),
};

/**
 * The one sidebar row with a count on its Pull requests button, at a phone's drawer (390) and the panel width (860),
 * light and dark, with the count as the fake GitHub gives it and written as 1, 10 and 99+ (the text set in the page,
 * so each width is drawn). Every button with a count is measured: the count's box must not cross its icon's box, must
 * stay inside its own button and the row that clips it, and must sit raised on its own icon (left edge at the icon's
 * right edge, middle on the icon's top line). Writes cc-boxes.json (each shot's one-row box, for the review marks).
 */
async function cornerCountShots({ shoot: shootAny, call, seeded, out }) {
  const { writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { PHONE, actPlanned, failures, log, openHome } = kit;
  const PANEL = { width: 860, height: 1000 };
  const caller = seeded.workspaces[0].agentId;
  const init = { init: `try { localStorage.setItem("@paseo:plugin-execution-approval-bypass", "true"); } catch {}`, noWide: true };
  const shoot = (name, vp, theme, drive) => shootAny(`cc-${name}-${theme}`, vp, theme, drive, init);
  const boxes = {};
  await actPlanned(call, caller, "set_display", { values: { showSidebar: true, enable_catch_up_sidebar_row: true, enable_new_sidebar_row: true, enable_prs_sidebar_row: true, enable_one_sidebar_row: true } });
  await new Promise(r => setTimeout(r, 1500));
  const drawer = async page => {
    await page.setViewportSize(PHONE); await page.waitForTimeout(400);
    const row = page.getByText(/^(New workspace|Workspaces)$/).filter({ visible: true });
    for (let i = 0; i < 3 && !await row.count(); i++) {
      const lead = await page.evaluate(() => [...document.querySelectorAll('[role="button"], button')].map(b => ({ b, r: b.getBoundingClientRect() })).filter(({ r }) => r.width && r.top < 100 && r.left < 120)
        .map(({ r }) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 }))[0] ?? null);
      if (!lead) break; await page.mouse.click(lead.x, lead.y); await page.waitForTimeout(1200);
    }
    const p = page.getByText("Plugins", { exact: true }).filter({ visible: true });
    if (await p.count() && !await page.getByTestId("follow-up-one-row").filter({ visible: true }).count()) { await p.first().click({ timeout: 5000, force: true }).catch(() => {}); await page.getByTestId("follow-up-one-row").filter({ visible: true }).first().waitFor({ timeout: 5000 }).catch(() => {}); }
  };
  // Waits for a count on Pull requests (the fake GitHub's review list arrives after the first paint).
  const counted = async page => {
    for (let i = 0; i < 40; i++) {
      const n = await page.evaluate(() => [...document.querySelectorAll('[data-testid="follow-up-one-row-prs"]')].filter(e => e.getBoundingClientRect().width && /\d/.test(e.innerText)).length);
      if (n) return true; await page.waitForTimeout(500);
    }
    failures.push("corner-count: Pull requests never showed a count"); return false;
  };
  const write = (page, text) => page.evaluate(t => {
    for (const b of document.querySelectorAll('[data-testid^="follow-up-one-row-"]')) for (const el of b.querySelectorAll("div, span")) if (el.childElementCount === 0 && /^\d+\+?$/.test(el.textContent.trim())) el.textContent = t;
  }, text);
  // Each button that has a count: its icon (the svg), its count (the element around the digits) and the button.
  const measure = (page, name) => page.evaluate(() => {
    const box = r => ({ x: r.left, y: r.top, right: r.right, bottom: r.bottom });
    const res = [];
    for (const b of document.querySelectorAll('[data-testid^="follow-up-one-row-"]')) {
      if (!b.getBoundingClientRect().width) continue;
      const svg = b.querySelector("svg"); const digits = [...b.querySelectorAll("div, span")].find(el => el.childElementCount === 0 && /^\d+\+?$/.test(el.textContent.trim()));
      if (!svg || !digits) continue;
      // The count's pill: the digits' nearest ancestor with a background.
      let pill = digits; while (pill.parentElement && pill !== b && getComputedStyle(pill).backgroundColor.replace(/\s/g, "") in { "rgba(0,0,0,0)": 1, transparent: 1 }) pill = pill.parentElement;
      // The nearest ancestor that clips (the host's sidebar row): a raised count must not lose its top to it.
      let clip = b.parentElement; while (clip && clip !== document.body && getComputedStyle(clip).overflow === "visible" && getComputedStyle(clip).overflowY === "visible") clip = clip.parentElement;
      res.push({ id: b.dataset.testid, text: digits.textContent.trim(), icon: box(svg.getBoundingClientRect()), count: box(pill.getBoundingClientRect()), button: box(b.getBoundingClientRect()), clip: clip && clip !== document.body ? box(clip.getBoundingClientRect()) : null });
    }
    const row = document.querySelector('[data-testid="follow-up-one-row"]');
    return { res, row: row ? box(row.getBoundingClientRect()) : null };
  }).then(({ res, row }) => {
    boxes[name] = row;
    for (const m of res) {
      const cross = m.count.x < m.icon.right - 0.5 && m.count.right > m.icon.x + 0.5 && m.count.y < m.icon.bottom - 0.5 && m.count.bottom > m.icon.y + 0.5;
      const inside = m.count.x >= m.button.x - 0.5 && m.count.right <= m.button.right + 0.5 && m.count.y >= m.button.y - 0.5 && m.count.bottom <= m.button.bottom + 0.5;
      // Raised and attached to its own icon (the developer, 2026-12-20: "a bit above the icon itself, so it's
      // understandable that its from that page, but not too much"): its left edge at the icon's right edge, its middle
      // on the icon's top line, so its lower-left corner sits at the icon's top-right corner.
      const h = m.count.bottom - m.count.y;
      const attached = Math.abs(m.count.x - m.icon.right) <= 1.5;
      const raised = Math.abs(m.count.y + h / 2 - m.icon.y) <= 1.5;
      const clipped = m.clip && (m.count.y < m.clip.y - 0.5 || m.count.bottom > m.clip.bottom + 0.5);
      log(`corner-count: ${name}: ${m.id} "${m.text}" icon ${JSON.stringify(m.icon)} count ${JSON.stringify(m.count)} button ${JSON.stringify(m.button)} clip ${JSON.stringify(m.clip)}${cross ? " COVERS ICON" : ""}${inside ? "" : " OUTSIDE BUTTON"}${attached ? "" : " NOT ATTACHED"}${raised ? "" : " NOT RAISED"}${clipped ? " CLIPPED" : ""}`);
      if (!attached) failures.push(`corner-count: ${name}: ${m.id}'s count "${m.text}" does not start at its icon's right edge`);
      if (!raised) failures.push(`corner-count: ${name}: ${m.id}'s count "${m.text}" is not raised half its height above its icon`);
      if (clipped) failures.push(`corner-count: ${name}: ${m.id}'s count "${m.text}" is cut by the row that clips it`);
      if (cross) failures.push(`corner-count: ${name}: ${m.id}'s count "${m.text}" covers its icon`);
      if (!inside) failures.push(`corner-count: ${name}: ${m.id}'s count "${m.text}" leaves its button`);
    }
    if (!res.length) failures.push(`corner-count: ${name}: no button with a count to measure`);
  });
  for (const theme of ["light", "dark"]) {
    for (const [w, vp] of [["phone", PHONE], ["panel", PANEL]]) {
      const open = async page => { await page.setViewportSize(vp); await openHome(page); await page.waitForTimeout(1500); if (vp === PHONE) await drawer(page); await counted(page); };
      await shoot(`${w}`, vp, theme, async page => { await open(page); await measure(page, `${w}-${theme}`); });
      for (const text of ["1", "10", "99+"]) await shoot(`${w}-${text === "99+" ? "99plus" : text}`, vp, theme, async page => { await open(page); await write(page, text); await page.waitForTimeout(300); await measure(page, `${w}-${text}-${theme}`); });
    }
  }
  await actPlanned(call, caller, "set_display", { values: { enable_one_sidebar_row: false } });
  writeFileSync(join(out, "cc-boxes.json"), JSON.stringify(boxes, null, 1));
}
