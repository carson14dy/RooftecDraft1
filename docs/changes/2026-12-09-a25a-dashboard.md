# 2026-12-09: A25a, the Dashboard

## Re-pin of design/canvas/v1/Artboard-brj7.dc.html (coordinator, 2026-12-09)

- **Three holes, nothing else.** The coordinator approved turning three lines of the design file into bag holes so the generated screen holds no design sample text: the date line (`{{pgDateLine}}`), the clocks banner (`{{pgClockBanner}}`, an object or null, inside the design's `sc-if`), and the Productivity period (`{{pgProdPeriod}}`).
- **Design logic unchanged in output.** The file's own script returns exactly the old strings and markup: `pgDateLine` is `NOW.line`; `pgClockBanner` is `{ job, href, sd, ftc }` read from `JOBS['P-1039'].clocks`; `pgProdPeriod` is built from `NOW.short`. The sample render is the same.
- **Pin hash** (design/canvas/v1/SHA256SUMS, and the `design` field of each tests/visual/goldens/manifest.json entry for this board): `8274393b83ef06bfc4e117d1fe9c937704f7ff4ed74805ddd71608766bf98a55` to `18c2789073cc1bec4b00bcf06900816a5956aeff3dfb91c7554c3cda9a1b6b3a`. No golden picture and no other manifest value changed.
- **Pixels unchanged.** Proved locally by `npm run port:check` (109 generated files match a fresh port), `npm run port:verify-canvas` (all checks pass, including the hash check), `tests/unit/a1a-pin.test.ts` and `tests/unit/dashboard-parity.test.ts` (the live bag's date line and period equal the design logic's, and the design's banner values are "Mon 2:10 pm" and "Tue 11:59 pm"). The pixel gate runs in CI.

## Live page

- `app/pages/dashboard/bag.ts`: `pgDateLine` is the real date and time; `pgProdPeriod` is the real month so far against last month ("Dec 1–9 vs all of November"); `pgClockBanner` is null, because the Dashboard data has no clocks yet.
- **Time zone:** the Dashboard data does not carry the company's zone (A19's business-hours setting), so `DashInput.timeZone` is optional and the page uses America/Chicago. Open: pass the company's zone when A19 supplies it.
- Tests: `tests/unit/dashboard-bag.test.ts`. `tests/unit/client-bundle.test.ts` passes after `npm run build` with no new allowlist entry.
