# Sample 5: walk the back half of the Owner's job flow

- **Task:** sample 5 lane, started by the coordinator for Carson DeYoung, 2026-12-15 (Carson, 2026-12-15: "generate all of information the app will need for each step and test it from start to finish. and fix issues throughout the entire process"; standing instruction "just do recommended").
- **Goal:** walk the back half (materials and order, permit, schedule and crew day, production with photos and a decking change order approved by the Owner, final inspection, closeout, payments and balance, warranty and certificate, the review request drafted only, the job's history) as the Owner on a local build, fix what is broken one pull request per fix, and keep one Playwright walk: `tests/e2e/sample-walk-back.spec.ts`.
- **Files:** `tests/e2e/sample-walk-back.spec.ts`, `tests/e2e/addresses.ts` (the spec's client addresses), this record, and each fix's own files (in its pull request and change note).

## How the walk runs: two tracks

A Missoula, MT job cannot reach "signed with its deposit paid" on main. Montana's rules (MTR-1 to MTR-5, `docs/spec/constants.md`) are unset, so the agreement preview and create refuse 409 `rule_set_unknown` (`server/agreements.ts:126`), and the payment schedule, the change order and the material order all need an executed agreement (`server/payment-ledger.ts:160`, `server/change-orders.ts:92`, `server/materials.ts:941`). That gate is a hard limit: no Montana value is invented and no South Dakota rule is used.

- **Track A (mechanics):** a job in a company with no area (the recorded rules). Its front half is seeded through the API exactly as `tests/e2e/a35a-materials.spec.ts` does: the cancellation windows are moved into the past in the test database only, then the Owner releases the hold, and the deposit is paid. Every back-half step is then done on the screens, in order, through closing the job.
- **Track B (Missoula):** a job in the Missoula, MT area with an approved quote. Each back-half tab opens with no error, every link has an address, and the screens say the agreement is held because the Montana rules are not set.

Sample 2's sample job (PR 277, merged 2026-12-16) stops at the same agreement gate, so Track B now walks it: the Owner adds it through the app's own Add route (409 Woodford St, Missoula, P-90001 and on), and each back-half tab is checked for its SAMPLE label, its no-send line and its held state.

## Environment

Local Docker PostGIS (`ops/compose.yaml` db service), a production build on port 3100, `ROOFTEC_OWNER_ONLY=on` (Carson's mode), and Node 22 in this container (`.nvmrc` says 26). The walk passes on main once PRs 280, 282, 287 and 289 are merged (all four merged 2026-12-15/16).

## Issues

| # | Step | Where | What happens | Fix or why left |
|---|---|---|---|---|
| 1 | Every project tab | `app/shell/ProjectFrame.tsx:215`, `app/styles/kit.css:100` | The breadcrumb read "P-10013280 Walk Ave": the link is `inline-flex`, and the space between its two children was dropped | Fixed: PR 280 (merged) |
| 2 | Materials and order | `app/pages/project/materials/sheets.ts:86`, `server/materials.ts:852` | Place order is off: "No line has a known quantity yet, so nothing can be ordered." Every line is unknown because the waste factor QTY-3 is unset (and no pricebook product or edge measurement exists). The server refuses any event on an unknown line, and QTY-3 is not typeable by the Owner (its setters are Carson and the roofing reviewer) | Left: the recorded open item `docs/plan/open-items.md:162`. QTY-3 is Carson's value. Unknown stays unknown; nothing is invented. Question 1 below |
| 3 | Production: decking change order | Production, Change orders | The Owner prepares, prices (+$540.00) and approves change order v2. It then stays a practice copy ("it changes nothing until a real change order is allowed"), because the right to cancel a change order signed at the home is unset (set by counsel). The contract in force stays v1 at $12,400.00 | Left: counsel gate, not bypassed |
| 4 | Production: crew day | Production, Crew and work order | With no crew login in the company (owner-only), the card says "Not assigned", draws no Assign control and gives no reason; readiness keeps "Crew: no crew is assigned" | Left: question 2 below |
| 5 | Production and closeout: photos | Overview Photos tab (`app/pages/project/overview/Overview.tsx:104`), `/crew` redirect (Owner 7) | The Owner had no screen that uploads a job photo. Physical completion needs 4 stages with photos, so the certificate, the warranty and Close the job were unreachable | Fixed: PR 289 (merged) (the Overview's designed Add photos control, with capture time as the crew phone takes it) |
| 6 | Closeout: review request | Closeout, Draft the request… (`app/pages/project/closeout/bag.ts:410`) | "Hand over puts the message on the follow-up person’s phone. the follow-up person sends it…": the design's hole opens a sentence and was filled with fixed lower-case words | Fixed: PR 282 (merged) (the read names the person who follows up, to that person only: the closeout read never names the seller, W52) |
| 7 | Production, Materials, Closeout on a Missoula job | `app/ui/generated/_pages/Project-{Materials,Production,Closeout,Payments}.tsx` | The chips and sentences read "Times are Central" on a Mountain-time job. The days are computed in the job's zone (`useJobZone`); only the fixed words are wrong | Left: fixed design text; a re-pin needs `design-ref/`, which is not in the repo |
| 8 | Production: permit on a Missoula job | `app/ui/generated/_pages/Project-Production.tsx:1414`, `:1675` | The Record permit sheet's button reads "City of Sioux Falls permit search", and the inspection line reads "The City asks for the request one working day ahead." The button only shows "not linked from this page yet" | Left: fixed design text; a re-pin is needed |
| 9 | Agreement, Closeout, Materials, Measure, Payments, Production, Quote | `app/routes/project-*.tsx` | Design links had no address: the breadcrumb's Pipeline on all seven, Materials' Suppliers…, and Closeout's "Set it in Settings" (the labor warranty years, which hold back closing). Seven routes read the office context as if it were the bag, so `$link` was lost | Fixed: PR 287 (merged) (and the five tabs' save notices, which had reached the toast through the same context) |
| 10 | Agreement on a Missoula job | Agreement tab | "Rules pack v0.1 - pending counsel · Times are local time (America/Chicago)" on a Mountain-time job | Sample 4's PR 284 (the Agreement tab names the job's time zone) |
| 11 | Materials on a Missoula job | Materials tab | "No pick list yet." with no reason; the reason (Montana rules not set, so no agreement) is only on the Agreement tab | Left: small; the Agreement tab says why |
| 12 | Every step | Stepper | The 12-step track stays at "Agreement: Here now" on an executed, paid and closed job, because the Materials step needs an order (issue 2) | Left: follows issue 2 |
| 13 | Closeout and Overview in Español | Closeout, Overview summary | About 20 Closeout sentences (Mark done…, Warranty pack, Ask for a review…) and the Overview's activity lines ("Payment added") read in English | Fixed: PR 296, merged (265 Spanish rows, two lines built with `tp()`); a few lines outside the list are left, named in its change note |
| 14 | Settings (on the way to the labor years) | `GET /api/tools/booking-contact` | Answers 409 `booking_contact_missing` while no booking contact is set, which the browser logs as a console error | Left: a designed answer; cosmetic |
| 15 | Production on the sample job (no agreement) | `server/readiness.ts:67`, `packages/domain/src/readiness.ts:144` | Readiness read "Permits and holds · an order hold is still running · Recorded on Dec 31, 1969": with no agreement the hold's time is the epoch, and it was shown as a record | Fixed: PR 299 (merged) |
| 16 | Quote on the sample job | sample 2's Add, quote step | The sample quote version is made at the direct rates, but its approval is refused (`total_unknown`): those rates are unset, so it has no customer total. The agreement step still runs and stops at the Montana gate (`rule_set_unknown`) | Left: the rates are Carson's values, like QTY-3 (issue 2) |

Not bugs, checked: the walkthrough's "When" prints as typed; the history lists every step (permit, schedule entry, change order, payments, closeout check) newest first; the balance reads $0.00 of $12,400.00 after the progress and final payments; the review request is drafted and never handed over or sent.

## Open questions for Carson

1. **Materials (QTY-3).** No material order can be placed on any job until the waste factor QTY-3 is set, by you and the roofing reviewer. Recommended: set QTY-3. A second, separate choice is to let a per-job waste typed on Measure (already stored, `project_waste`) feed the quote's takeoff as an entered value.
2. **Crew in owner-only mode.** Assigning a crew needs a crew login, and owner-only allows only your sign-in. Recommended: allow a crew record with no login to be assigned to the install, so readiness can read it.
3. **Montana back half.** Every back-half step for a Missoula job waits on MTR-1 to MTR-5 (counsel).
4. **Re-pins.** Issues 7 and 8 need a design re-pin, so that a Missoula job's fixed words read "Mountain" and "City of Missoula".

## Checks

- `npx playwright test tests/e2e/sample-walk-back.spec.ts` on main with PRs 280, 282, 287 and 289 merged (local production build, PostgreSQL 18 + PostGIS 3.7.0, owner-only on): Track A and Track B passed (2 passed).
- Each fix's own checks are in its change note and pull request.

## Exit lines

None of the rev 17 exit lines is changed by this lane. Not run: the B1 and C exit lines (a walk, not a stage task).

## Effort, wall clock, waits, cost

- Effort and wall clock: not measured.
- Provider wait and user wait: not measured.
- Cost: $0. Local Docker only, and nothing paid.
