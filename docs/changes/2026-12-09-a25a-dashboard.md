# 2026-12-09: A25a, the Dashboard

## Re-pin of design/canvas/v1/Artboard-brj7.dc.html (coordinator, 2026-12-09)

- **Three holes, nothing else.** The coordinator approved turning three lines of the design file into bag holes so the generated screen holds no design sample text: the date line (`{{pgDateLine}}`), the clocks banner (`{{pgClockBanner}}`, an object or null, inside the design's `sc-if`), and the Productivity period (`{{pgProdPeriod}}`).
- **Design logic unchanged in output.** The file's own script returns exactly the old strings and markup: `pgDateLine` is `NOW.line`; `pgClockBanner` is `{ job, href, sd, ftc }` read from `JOBS['P-1039'].clocks`; `pgProdPeriod` is built from `NOW.short`. The sample render is the same.
- **Pin hash** (design/canvas/v1/SHA256SUMS, and the `design` field of each tests/visual/goldens/manifest.json entry for this board): `8274393b83ef06bfc4e117d1fe9c937704f7ff4ed74805ddd71608766bf98a55` to `18c2789073cc1bec4b00bcf06900816a5956aeff3dfb91c7554c3cda9a1b6b3a`. No golden picture and no other manifest value changed.
- **Pixels unchanged.** Proved locally by `npm run port:check` (109 generated files match a fresh port), `npm run port:verify-canvas` (all checks pass, including the hash check), `tests/unit/a1a-pin.test.ts` and `tests/unit/dashboard-parity.test.ts` (the live bag's date line and period equal the design logic's, and the design's banner values are "Mon 2:10 pm" and "Tue 11:59 pm"). The pixel gate runs in CI.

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
- Retired jobs count in Follow Up and Lost & Dead.
- The company time zone comes from the viewer record, with America/Chicago as the fallback.
- "Your last N" is the design's wording, even for N=1.
- The Dashboard imports only the generated page parts (`app/ui/generated/_pages/Artboard-brj7`, from PR 91's split), so the office shell's markers keep one hit each in the client bundle, as before A25a.

## Checks

Last local run at `57b43a2`: `npm run typecheck`, `npm run build`, `npm run words:check`, `npm run port:check`, `npm run port:verify-canvas`, `npm run secrets:check` and `npm run licenses:check` passed. `npm test`: 3,263 passed. Database (a25a, a15, a16a): 36 passed. End-to-end (a25a-dashboard, smoke, design-cream-1): 10 passed. The full database and end-to-end suites have not been run on this branch yet. The pixel gate and canvas checks run in CI.

Open: the nav "Dashboard" link still goes to `/planned/dashboard`; Approvals and Paperwork dates wait for A26; Schedule and productivity wait for A25b; the strip's "entered this period" count shows "–".
