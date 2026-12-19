427. **A gear lands on its settings** (`a-gear-lands-on-its-settings`). A page's gear opens the settings that page
   reads, revealed as a settings search pick does (`openSettingAt`, `client/settings-reveal.ts`), never the top of a
   category: the Pull requests page's gear opens Settings → Pull requests' Pull requests section, and in its Stats
   view its PR statistics section (`PRS_SETTINGS`, `shared/settings-nav.ts`, each an id in the settings index). 2026-12-12, the live
   review: the page's gear landed on Following's top. Guarded by `tests/prs-design.test.ts`. The reveal stays on its row (`holdReveal`): a category's cards load on their own, and one that fills in above the row
   after the scroll pushed it out of view (2026-12-17, the Stats gear on the Pull requests page, where Shipping PRs and
   Reviewer lists load above PR statistics). For 10 s any growth above the row centres it again; the developer's own
   wheel, touch, click or key lets go at once. Guarded by `tests/settings-search.test.ts` ("stays pinned"). A section is
  revealed by its heading alone, never widened to its card (`findSettingRow`): found while its repository list was
  still loading, PR statistics widened to the whole section, the list filled in past the screen and the centred block
  put the heading above the top (2026-12-19, prs-design gear-stats on phone and 1440). Guarded by
  `tests/settings-search.test.ts` ("by its heading alone").
