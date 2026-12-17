// Paseo 0.17+ folds a finished turn (Settings → Chat display, "Collapse turns" by default) behind one summary row
// (`turn-summary`), Follow-up's cards in it too. A scene that shoots something inside a finished turn opens the
// turns that hide it first, exactly as the developer would, and never looks past the fold any other way.
const COLLAPSED = '[data-testid="turn-summary"] [aria-expanded="false"]';

// Opens every folded turn on screen, then waits for `target`; repeats while the timeline is still drawing.
export async function openTurnsFor(page, target, { timeout = 60_000 } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    for (const row of await page.locator(COLLAPSED).filter({ visible: true }).all()) await row.click().catch(() => {});
    try { await target.waitFor({ timeout: 2_000 }); return; } catch (e) { if (Date.now() > end) throw e; }
  }
}
