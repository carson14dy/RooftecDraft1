# Brief: A43b remainder, the Pricebook's Suppliers tab on the existing routes

Project: Rooftec
Tier: L (a role answer: the book's new `suppliers` verb). Plan gate passed 2026-12-13 under Carson's standing approval of 2026-11-06.
Skill stack: Feature build

Changed after the plan gate (2026-12-13, coordinator): the book's `suppliers` verb is `can(material.manage) && can(pricebook.manage)`, because `docs/spec/permissions.md:107` holds back the General contractor's full Suppliers tab until Carson decides; he reads the list with no Add or Edit. Owner and Admin add and edit; no permission changed.

## Goal
The Pricebook's Suppliers tab lists the company's suppliers and lets the people the server allows add and edit them, through the routes Project Materials already uses. Nothing on the tab answers "not built yet".

## Why
`docs/plan/open-items.md` ("A43 screen (2026-12-12)", item 1) said there was no suppliers route and no hidden-conditions read. Recon on 2026-12-13 found that item mostly stale:
- `GET /suppliers` (`purchase.read`), `POST /suppliers` and `PATCH /suppliers/:id` (`material.manage`) exist at `server/materials.ts:1282-1349`.
- The Hidden conditions tab draws PRC-10 setting chips and the tarp standing price. Both are live already (`app/pages/pricebook/bag.ts:241`, `tabs.ts:98-105`). It needs no record read.
What is really missing: the book's `may` has no suppliers verb (`server/pricebook.ts:136`), and the screen holds the tab (`app/pages/pricebook/tabs.ts:5-7`, `bag.ts:10, 94, 296`).

## Scope
- In:
  - **T1, engine:** the book's answer (`pricebookMay`, `server/pricebook.ts:136`) gains `suppliers` (may write) and a read flag (may list).
    - Compute both with the same authorize call the `/suppliers` routes use, stored per-person levels included.
    - `app/pages/pricebook/data.ts` (`BookMay`) carries them.
    - Test as a matrix over every role, including a stored per-person level: the flag equals whether `GET` / `POST /suppliers` actually succeed (database trigger included). No expectation is hard-coded per role.
  - **T2, screen:**
    - The Suppliers tab reads `GET /api/suppliers` only when the read flag is true.
    - `pgSups` shows name, kind word, phone and note.
    - Add (`POST`, keyed) and Edit (`PATCH` with revision; a 409 shows the stale alert) go through the P-75 sheet that Project Materials mounts. Reuse its mounting (`app/pages/project/materials/sheets.ts`, `Materials.tsx:22-34`); make no edit under `app/ui/generated/`. If Edit cannot be prefilled without touching generated code, stop and report.
    - `pgMayPrice` takes `may.suppliers` while the Suppliers tab is open. Test both ways: a person with the suppliers right but no price right, and the reverse, gets no control of the other kind on any tab.
    - Duplicate names and the MAT-4 store-ID chip follow exactly what Project Materials does today. If it has no rule, draw no chip and add no server rule.
  - **T3, records:** fix the stale comments (`tabs.ts:5-7`, `bag.ts:10`, `Pricebook.tsx:5`) and split open item 1:
    - suppliers are done;
    - the hidden-condition values wait for C14 and PRC-10 (Carson);
    - the General contractor's add-product stays parked (`server/authorize.ts:201`, Owner first).
- Out:
  - Any permission change. Ungranted Sales keep the 403 on `GET /suppliers`: the tab shows the note line and no list, and does not call the route.
  - The General contractor's add-product right.
  - PRC-10 and C14 values.
  - A unique supplier name.
  - Edits under `app/ui/generated/`.

## Constraints
- Test-first. No new dependencies. The page never branches on role; it follows the server's answer. The General contractor's supplier writes are shared role checks kept as built (plan line 1069).
- No real supplier or cost data in fixtures.

## Acceptance checks
- [ ] `npm run typecheck`; `TEST_DATABASE_URL=… npx vitest run --config vitest.integration.config.ts tests/integration/a43-pricebook-roles.test.ts tests/integration/a43-pricebook-screen.test.ts tests/integration/a35-materials.test.ts` (the role matrix).
- [ ] `npx vitest run tests/unit/a43-pricebook-bag.test.ts tests/unit/a43-pricebook-parity.test.ts tests/unit/client-bundle.test.ts`:
  - the Suppliers tab matches the design's sample for the Owner and the General contractor;
  - ungranted Sales get the note and no list;
  - no supplier control calls the "not built yet" toast;
  - the `pgMayPrice` swap holds both ways.
- [ ] Playwright on `/pricebook` as the Owner: add a supplier, then edit it; a stale edit shows the 409 alert; a double submit makes one row; no "not built yet" toast.
- [ ] The words check (`tests/e2e/canvas-gate/words.txt` and its runner) and `npm test` pass.

## Open questions (Carson)
1. Should Sales and the Project manager without "Sees internal costs" see the supplier list (the design draws it for Sales), or only the note? It is built as the note only, because the route refuses them.
2. Which supplier is the West store that carries the MAT-4 chip, if Project Materials has no rule?
3. Should the server refuse a duplicate supplier name?
4. C14 and PRC-10 (the decking price per sheet and the pre-authorized cap).
