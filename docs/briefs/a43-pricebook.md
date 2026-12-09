# Brief: A43, Pricebook, custom prices and the price import

Project: Rooftec
Tier guess: L (prices, money, and who sees costs)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
The Pricebook works on real data for every role. Custom prices have "Restore the default" and keep their history, and a person can import a price file they upload. A preview comes first, and nothing is saved before they confirm.

## Why
Plan task A43 (`docs/plan/rooftec-app-plan.md`, "A43 · Pricebook, custom prices and the price import", and 1.4c with its parts 10 and 11). Carson will load real store prices after go-live from his own copy of the price map, never from git.

## Scope
- In:
  - `app/pages/pricebook/` replaces the old `pricebook.tsx`;
  - standing prices; suppliers;
  - neutral display names for product lines and stores;
  - custom prices on the Rates and Products tabs, with "Restore the default";
  - the import: a pure parser in `packages/domain/src/price-import.ts`, one route in `server/pricebook-import.ts`, one migration for the import record (file name, fingerprint, who, when, row counts), and the preview sheet;
  - the price source value "store web listing";
  - the dated lines the plan names: question 40 and canvas decision C4.
- Out:
  - any real price, store name, brand or price file;
  - any outside service.

## Context pointers
- Plan: the A43 entry and its dated lines; 1.4c (parts 10 and 11); 1.3 rule 4.
- Rules and specs:
  - `docs/spec/permissions.md` (who sees costs, customer rates, standing prices, overhead and margin);
  - `docs/spec/constants.md` (LAB-2, LAB-4, LAB-7, MAT-2, MAT-4, QTY lines; unset stays unknown);
  - `docs/spec/acceptance-pack.md` (`stale-price`).
- Existing code:
  - A18 settings and custom rates: `db/migrations/044_custom_rates.sql`, `server/settings.ts`, `server/rates.ts`;
  - the pricebook routes: `server/pricebook.ts`, including A15's `GET /pricebook/costs`;
  - the role and amount rules: `packages/domain/src/access.ts`, `server/authorize.ts`, `server/job-scope.ts`;
  - the sweeps: `tests/integration/a15-sweeps.test.ts`.
- Screens: the port tool and pinned design for `Pricebook` (A1b, A7c). See how earlier screen tasks met "screen done".
- Change notes: `docs/changes/README.md`. Write `docs/changes/2026-12-09-a43-pricebook.md`. CHANGELOG.md takes no new entries.

## Constraints
- **No supplier cost, price map, store name, brand or import file in git.** Fixtures and tests use synthetic prices and invented names only.
- **Values default from constants.md.** An unset value stays unknown and is never zero.
- **A custom price keeps its history.** "Restore the default" brings back the signed value and keeps the history.
- **Who sees costs follows permissions.md,** checked in the route and in the database (RLS and views).
- **No new dependencies.**
- **Migrations 053–059.**
- **Smallest complete change.** Keep the rule tests.
- **Do not edit:** `app/ui`, `app/styles/pages`, `tests/visual`, design/canvas, constants.md values or golden values, unless the screen-done rule needs a reference picture. In that case, stop and ask.

## Acceptance checks
- [ ] `npm run typecheck` and `npm test` exit 0, with `stale-price` unchanged.
- [ ] The integration tests for each role on the plan's Tests line pass:
  - Sales: product states and no costs; sees and changes the customer base rates.
  - Jaran:
    - reads products and the recipe;
    - changes supplier prices, labor rates and suppliers;
    - never gets a customer rate, a hidden-condition customer price, a standing price, or the overhead or margin rows.
  - Jaran, Sales and a Project manager read the pitch step, the pitch bound and coverage, and are refused a change to any of them.
  - The Owner gets "Change…" on the pitch step and the pitch bound.
- [ ] The import tests on synthetic files pass, every item on the plan's import Tests line:
  - the preview equals what is saved;
  - nothing is saved before confirm;
  - the same file twice changes nothing;
  - an empty cell stays unknown;
  - a formula-like cell is stored as text;
  - a row for a hidden price is refused;
  - LAB-2, LAB-4 and coverage rows are refused for every role;
  - an unreadable row is listed and skipped;
  - every saved row has its history and file name;
  - no version already made changes;
  - private columns show as "private column, not imported" and are never stored.
- [ ] The word list has no store or product brand on screen. Question 40 and C4 each have a test.
- [ ] The A15 sweeps cover the new routes. table-guard, migrations and t9-export-restore pass.
- [ ] `Pricebook` meets the plan's "screen done".

## Open questions
- What "screen done" requires for Pricebook (pixel parity, reference pictures), and whether that touches another lane's files.
