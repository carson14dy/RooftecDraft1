# 2026-12-09: A25a, the Dashboard

## Re-pin of design/canvas/v1/Artboard-brj7.dc.html (coordinator, 2026-12-09)

- **Three holes, nothing else.** The coordinator approved turning three lines of the design file into bag holes so the generated screen holds no design sample text: the date line (`{{pgDateLine}}`), the clocks banner (`{{pgClockBanner}}`, an object or null, inside the design's `sc-if`; only its job number remains a text hole, see the CSS-wrapper rule below), and the Productivity period (`{{pgProdPeriod}}`).
- **Design logic unchanged in output.** The file's own script returns exactly the old strings and markup: `pgDateLine` is `NOW.line`; `pgClockBanner` is `{ job: 'P-1039', href }`; `pgProdPeriod` is built from `NOW.short`. The sample render is the same.
- **Pin hash** (design/canvas/v1/SHA256SUMS, and the `design` field of each tests/visual/goldens/manifest.json entry for this board): `8274393b83ef06bfc4e117d1fe9c937704f7ff4ed74805ddd71608766bf98a55` to `18c2789073cc1bec4b00bcf06900816a5956aeff3dfb91c7554c3cda9a1b6b3a`. No golden picture and no other manifest value changed.
- **Pixels unchanged.** Proved locally by `npm run port:check` (109 generated files match a fresh port), `npm run port:verify-canvas` (all checks pass, including the hash check), `tests/unit/a1a-pin.test.ts` and `tests/unit/dashboard-parity.test.ts` (the live bag's date line and period equal the design logic's, and the banner object is `{ job, href }`). The pixel gate runs in CI.

- **Final re-pin, eight more holes (coordinator-approved, 2026-12-09), same conditions.** Every other month name, day name, date and time the page's markup showed as text or aria is now a hole, each returning exactly its old string in the design's own logic, so the sample DOM, pixels, canvas and goldens are byte-identical. Old text, by hole:
  - `pgBoardHead`, the Team Hub heading: "Leaderboard, November".
  - `pgStatsAria`, the stats list's label: "Work done, November 1 to 14, against all of October".
  - `pgWeekAria`, the week strip's label: "Week of Nov 8 to Nov 14. The bold date is the day shown.".
  - `pgNowLabel`, the "Now" marker in the day list: "Now 10:12". (The week list's marker is the design's literal again, see the CSS-wrapper rule below.)
  - `pgNowTime`, the "Now" tab on the day grid: "10:12".
  - `pgRevHead`, the hidden lead-in of the company totals: "Company totals, November: ".
  - `pgMatchWhat`, the bold line of the booking-match dialog: "Roof inspection, Tue Nov 17, 4:00 pm".
  - `pgMatchBooking`, the rest of that line: " · 1408 E Aspen Ridge Pl · booked online Fri Nov 13, 7:42 pm".
  - **Pin hash:** `18c2789073cc1bec4b00bcf06900816a5956aeff3dfb91c7554c3cda9a1b6b3a` to `9d892e2f3f8b5d7b4b189b3ec44766417909be433c477d40848ba56576fe8cae` (design/canvas/v1/SHA256SUMS and the `design` field of the 50 manifest entries; the pin passed through `dd51e602...` and `ed816dc8...` on the way). No golden picture and no allowed-difference box changed. **Text-node rule:** every hole replaces an entire original text node, all the text between two element boundaries, never part of one. The first re-pin made the clocks banner's ` Mon 2:10 pm · ` into ` {{sd}} · ` (three text nodes), which Chromium shapes differently and the pixel gate caught as 43 different pixels on every Dashboard case; `tests/unit/repin-text-nodes.test.ts` guards the rule.
  - **CSS-wrapper rule, and the pixel-gate failure it fixes (case `dashboard-week-1440x900`, 892 different pixels on a06be81).** A text hole renders as `<span class="sc-interp">text</span>`, one span the design's literal text did not have. The page sheet's `.sv-agnow span{...}` (app/styles/pages/Artboard-brj7.css, the pill) is a descendant rule, so it styled that wrapper as a second pill inside the week agenda's "Now" marker. The design CSS is frozen, so the hole is gone: the marker at `<li class="sv-agnow">` is the design's literal "Now 10:12" again, byte for byte as pinned. The same audit (every rule of the sample's four sheets, tokens, shell, kit and the page sheet, against every hole's ancestors: descendant, child and sibling selectors ending in `span` or `*`, and bare pseudo-classes) found `.sv-leg span` reaching the banner's three texts. The banner's two runs " Mon 2:10 pm · " and " Tue 11:59 pm" are literal again (the banner never renders live: `pgClockBanner` is null). The banner's job number stays a hole, because a literal "P-1039" in the production bundle trips the client-bundle sentinel (`tests/unit/client-bundle.test.ts`, which is unchanged); its two matching rules are inert (`min-width` does not apply to an inline box; `white-space:normal` is what the wrapper inherits from the outer span the same rule styles), and they are the one named exemption in the guard. The coordinator approved the exemption on 2026-12-10, before the merge (`04ebe51`). Every other hole is reached only by the reduced-motion reset and the selection colours, which a wrapper cannot show. `tests/unit/repin-text-nodes.test.ts` now parses the four sheets and fails when a rule reaches a hole's wrapper (selectors ending in `span`, `*`, or a bare pseudo-class, by tag, class, id and combinator), and when the literals above are made holes again.
  - **A25b owns the literals** at the week agenda's `sv-agnow` ("Now 10:12") and the banner's two runs. To give them live data, A25b needs a design change that leaves no rule over a wrapper (a class on the span, or a rule edit with Carson's sign-off), not a hole in the same place.
  - **Checked on the sample build:** the four Dashboard cases (`dashboard-1440x900`, `dashboard-collapsed-1440x900`, `dashboard-390x844`, `dashboard-week-1440x900`) shot in one browser from main `a8b69cc` and from this branch differ by 0 pixels (main against main: 0). A sweep of every `span.sc-interp` on the branch's sample page (day and week, 1440 and 390 px) found no rule over a wrapper of these holes except the banner's job number above. The pixel gate itself runs in CI.
  - **Not holes:** the "Open in Maps" link's hash (`#storms=2026-11-13`) is a link, not text (see the Maps reading below); the map's aerial-photo caption lives in the shell's KitMap, not in this page, and is off on the Dashboard (`kitMapShow` false).
  - **Live values** (`app/pages/dashboard/bag.ts`, the company's zone): `statsAria` names the same real period as the visible `pgProdPeriod` ("Work done, December 1 to 9, against all of November" beside "Dec 1–9 vs all of November"); the week is the Sunday-to-Saturday week holding today; the month headings name the real month. The booking-match texts are empty, because that dialog is closed on the Dashboard.
- **Hydration.** The page reads the clock only after mount: on the server and the first client render `now` is null and every clock text (date line, periods, months, week, "Now", "Last worked") is empty; it is set on mount and read again each minute. `tests/unit/dashboard-hydration.test.ts` renders the page at different minutes and compares the markup.

## Routes

- `/` renders the Dashboard in the office layout (`app/routes.ts`, `app/routes/_office.tsx`, `app/routes/dashboard.tsx`). `app/routes/index.tsx` and `app/paper/opening.ts` are deleted.
- The card data is under `/home/*` (`server/dashboard-cards.ts`, registered in `server/api.ts`): the pipeline strip, Projects and Opportunity leads. Not `/dashboard`, because the routes carry counts and one job's own figure, never a sum across jobs.
- Sales keeps A24's redirect to `/map`. The General contractor sees the strip and Projects; Leads is withheld (no `lead.create`).
- The CI home-page step follows the redirect to sign-in.

## Page

- `app/pages/dashboard/bag.ts`: the pure page bag. `pgDateLine` is the real date and time; `pgProdPeriod` is the real month so far against last month ("Dec 1–9 vs all of November"); `pgClockBanner` is null, because the Dashboard data has no clocks yet.
- `app/pages/dashboard/Dashboard.tsx` and `cards.ts`: data fetched on the client, so the loading and unavailable states are reachable; a 403 on leads shows as the card's denied state.
- Time zone: the company's zone comes from the viewer record, with America/Chicago as the fallback.
- Tests: `tests/unit/dashboard-bag.test.ts`, `tests/unit/dashboard-parity.test.ts`, `tests/integration/a25a-dashboard.test.ts`, `tests/e2e/a25a-dashboard.spec.ts`. `tests/unit/client-bundle.test.ts` passes after `npm run build` with no new allowlist entry.

## Readings (2026-12-09, our reading, for Carson to overrule)

- "Worked on last" means the newest of the person's own writes in the last 90 days (the audit read is bounded to 90 days).
- **"Worked on" is the person's own writes only.** It counts only the person's own writes in the last 90 days, so someone who has written to no job in 90 days sees an empty Projects card even when open jobs exist.
- **"Open in Maps" carries the design's hash.** The link keeps `#storms=2026-11-13`; the live link resolves through the shell's `$link`, which sends Maps to its old-screen address.
- Retired jobs count in Follow Up and Lost & Dead.
- The company time zone comes from the viewer record, with America/Chicago as the fallback.
- "Your last N" is the design's wording, even for N=1.
- The Dashboard imports only the generated page parts (`app/ui/generated/_pages/Artboard-brj7`, from PR 91's split), so the office shell's markers keep one hit each in the client bundle, as before A25a.

## Checks

Last local run at `57b43a2`: `npm run typecheck`, `npm run build`, `npm run words:check`, `npm run port:check`, `npm run port:verify-canvas`, `npm run secrets:check` and `npm run licenses:check` passed. `npm test`: 3,263 passed. Database (a25a, a15, a16a): 36 passed. End-to-end (a25a-dashboard, smoke, design-cream-1): 10 passed. The full database and end-to-end suites have not been run on this branch yet. The pixel gate and canvas checks run in CI.

Open: the nav "Dashboard" link still goes to `/planned/dashboard`; Approvals and Paperwork dates wait for A26; Schedule and productivity wait for A25b; the strip's "entered this period" count shows "–".

## Test fix: a45 wrong customer id (2026-12-09)

`tests/integration/a45-customers.test.ts` built a wrong customer id with `mine.contactId.replace(/.$/, "0")`, which is the real id whenever the id already ends in "0" (about one run in 16): the request then reached the real customer and returned 409, not 404. The last character now always differs ("1" when it is "0", else "0"). No other test builds an id this way.
