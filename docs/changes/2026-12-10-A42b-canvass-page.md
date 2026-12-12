## 2026-12-10: A42b, the live Canvass page at `/canvass`

Brief: [docs/briefs/a42-canvass.md](../briefs/a42-canvass.md), the A42b plan and its plan gate. Key table: [docs/tasks/A42-canvass-keys.md](../tasks/A42-canvass-keys.md). Record: [docs/tasks/A42.md](../tasks/A42.md). The re-pin it builds on merged in pull request 148.

### Carson's words (2026-12-10, word for word; the decision register, part I)
- "for the mapping I eventually plan on pulling information we have already from storm atlas my local app."
- "its still a work in progress but the property maps section is the most advanced we have got so far. so implement what you want from that into our plan instead of starting from scratch. It can be for mapping and canvassing."

### What changed
- **`/canvass` is live** in the office layout. The generated Canvass board is drawn through a pure values builder (`app/pages/canvass/values.ts`) on real data:
  - selection by "This map view", by territory or near a storm day;
  - door-result counts;
  - assigning, at most 500 per request, with the 501st refused;
  - saving a territory from "This map view" (as a box, with an optional storm day) and retiring one;
  - peddler licences;
  - the export.
- **The building drawer P-101 and the Do-not-knock sheet P-100** are mounted the way the Pipeline mounts its sheet: a page-built overlay, `m.open`, and a portal.
  - The drawer's values come from `app/pages/shared/building-drawer.ts`, which `/maps` can reuse later.
  - The owner line shows only as the A41 drawer answers each role.
  - Do not knock asks for its reason. The drawer reopens after Save.
  - Directions open "your maps app".
  - "Start a lead here" hands off to `/map?building=<id>` until the A29 New lead sheet is on main.
- **The map** is `MapHost` with the canvass status dots and the view reported back (`canvass` and `onView` are passed to `MapView` only when given; `/maps` is unchanged).
- **Server:**
  - `GET /territories` returns `stormDay`.
  - `GET /canvass/export.csv` writes an audit row (the job export's shape, with no owner data), so "The download is recorded in Activity." is true.
  - For a role without `canvass.record` (the General contractor), the canvass reads leave out Do not knock (review round 1).
- **Words:** about 100 Spanish rows.

### Dated lines (the Maps and Canvass lane, under "recommended", 2026-12-10)
- 2026-12-10. **Nothing retires in A42b.**
  - The old `/map` Canvass tab and `CanvassPanel.tsx` stay: only they rename and reassign a territory, and the board links there.
  - `CanvassSection.tsx` stays, because `/map`'s building panel uses it.
  - The nav's Canvass link stays on `/map?tab=canvass` until the board gains those controls.
  - The plan row's retirement is not met; it is in the decision register.
- 2026-12-10. **The General contractor does not see Do not knock.** This is design decision D113.2 (`doorSeen` is "" for him). The page and the server both hold it.
- 2026-12-10. **Correction to A41b's line** "the board has no slot for the owner line": P-101, the design's building drawer for Maps and Canvass, has the owner and occupancy slots, and they are filled here.
- 2026-12-10. **Open: the owner's mailing address** (Owner and Admins, plan 1.4i) has no slot in P-101. Adding one is another shell re-pin. Nothing is shown or stored.
- 2026-12-10. **Open: some text stays English in Spanish.** This covers the server-worded history lines, "access ended", "(City parcel)" and "Contractor on the permit". These screens are for office roles only.
- 2026-12-10. **Tests edited outside their tickets:**
  - `tests/unit/phone-layout.test.ts` now forbids only `canvass/phone`, because `/canvass` is now an office route.
  - `tests/unit/words-screens.test.ts`: the two loose rows were lengthened (review round 1).
  - `tests/integration/a42-canvass.test.ts` (2026-12-12): the General contractor's selection has no `do_not_knock` count key at all (not a zero), and the earlier result is recorded by a different member from the Do not knock, so the check that the setter's name never reaches him cannot pass by accident.
- 2026-12-12. **The server finishes D113.2.** The selection's `byStatus` drops the `do_not_knock` key for a viewer without `canvass.record`; the page's types take a partial count map.
- 2026-12-12. **Start a lead here still hands off to `/map?building=<id>`.** A29's New lead sheet is on main now, but it opens from `/pipeline?new=lead` and takes no building; the lead from a building (mx2) lives on the old map. Wiring a building into the sheet is its own ticket.
- 2026-12-12. **Open for Carson: an inference channel to the General contractor.** In his selection a Do-not-knock building comes back with `status: null` and blank words, where a never-visited one says "Not visited", and its history keeps the earlier result. That pair marks the building without naming the status. The test pins this shape ("answered as if no status were shown"); the alternative is to answer it exactly as "Not visited" or to leave the building out of his selection, as his map dots already do. Recommended: leave it out, in a follow-up.
- 2026-12-12. **The building detail still sends every viewer the fixed sentence `words.doNotKnock`** ("Do not knock is permanent…"). It is page text, not building data, so it stays.

### Checks
See the record.
