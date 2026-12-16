343. **The Overview shows the whole workspace** (`the-overview-shows-the-whole-workspace`). The new view opens on the
   Overview, a board of everything the developer needs to know at a glance, never on the first ask alone: the goal
   (two lines, Read all), what the main agent is on now, the spec and the pinned resources as one line of chips; Needs
   you as **one card** that counts its asks, steps through them numbered 1 to N (as its "2 of 6" says), opens one at a
   time answerable in place (the reader's own page for it, `bare`) with Previous and Next, and moves to the next once
   answered; the main agent's latest turn and its reply box; pull requests by what each waits on (invariant 295's rows);
   tasks, agents, resources, the recent activity Follow-up already keeps (`activityPage`, no new source) and cards.
   Where each tile goes is one pure function (`boardLayout`, `shared/overview-board.ts`): Needs you leads when
   anything needs the developer, with the main agent under it, else the main agent; columns grow with the reader's
   width (one on a phone and the side panel, then two, three and four), each tile into the shortest column so far,
   never an empty column. The rules the 2026-12-08 review added:
   - **The chat fills the screen; nothing else stretches.** On a desktop the main agent's chat grows to the fold (the
     window's height under the columns), its reply box at the bottom; no fixed height. Every other tile keeps its own
     height: an empty bordered box reads broken, whitespace under a short column reads calm (2026-12-09 review).
   - **Show what exists, once.** Agents whenever there is an agent; the activity from three columns up or whenever the
     board holds fewer than `SPARSE_TILES` tiles, leaving out what the card already holds (an open ask); a Resources
     tile only when the band's chips (`BAND_CHIPS`) can't hold every pinned resource. A sparse board looks small,
     never padded with what is already on screen.
   - **A count lists what it counts.** The PR tile's rows are every open PR (`overviewPrRows`): the waits, then the
     approved ones ("approved · ready to merge"). The phone's dock has no "Cards 0": Cards, like Resources, shows once
     there is one. Where the newest card shows in full (four columns), the Cards tile lists only the
     others, and none means no tile.
   - **A card leads with why it is there.** A PR event's card ("Merge conflict to fix on #7307") shows the named PR's
     facts (`prState`), never the newest PR's, and its chips lead with what is wrong (a failed check, a conflict).
   - **Say it once.** A page in the card never repeats its title: a brief's card carries its own kind and ask, so the
     reader adds only the walk above it.
   - **The card and the index are one thing.** The view holds the card's ask (`boardAsk`); the index marks that row
     beside the Overview row, and on the Overview an ask's index row moves the card to it (no page, no step of the
     history). Off the Overview the row opens its page as before.
   - **Counts agree.** Every PR count in the view is one tally (`prTally`, `shared/view-r.ts`): open PRs (not
     `finishedPr`, invariant 271), with merged and closed beside them. The header says "14 open, 3 merged", the index
     and the dock count 14, the tile says "14 open, 3 merged". The review found "3 of 17 PRs merged", "17" and "14".
   The index keeps its sections as the way to jump (its first row is the Overview; the phone keeps its dock of section
   tiles above the same board). 2026-12-08, the developer, rejecting round 3 (#607): "make an overview that's really an
   overview, like shows everything the user needs at a glance. On a large screen, you can show more stuff", and keep
   "the buttons to easily reach the sections". Guarded by `tests/overview-board.test.ts` (every shape the live survey
   found, at every width; the tally) and `tests/view-r-tab.test.ts` (the card browses in place, the index marks it and
   moves it, Back skips the walk).
