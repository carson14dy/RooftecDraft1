# Brief: Owner reach, editing the lead's contact details

Project: Rooftec
Tier guess: L (a new server write on contact data that consent hangs on)
Skill stack: Feature build

## Goal
On a job's Lead page Carson presses Edit on the customer block, changes the customer's name, phone or email (or adds a missing phone or email), and saves. The change is in the job's history, and a changed or new phone or email starts with no consent: he records consent again with the consent controls already on the page.

## Why
Carson, 2026-12-14: the Owner can do everything; finish blocked features with the recommended choice. Today the Lead page says "Contact details are read here. Editing them is not built yet." (`app/pages/project/lead/bag.ts:397`), and no server route edits a contact. The design already draws the Owner's Edit button and edit form (`app/ui/generated/_pages/Project-Lead.tsx:500-560`, `pgCu.canEdit`, `pgCu.editing`; the design's own rule is `app/sample/lead-design.ts:275`).

## Choice made for Carson (recommended, the more protective option)
Consent belongs to a number or address, not to a person: when a phone or email value changes, its call, text and email choices go back to "no" in the same UPDATE (never set to yes, even briefly), so consent given for an old number never covers a new one. A newly added phone or email starts with no consent and no stamp. Clearing a value (removing the only phone or email) is not offered in this step. Do-not-contact and opt-outs are untouched.

Limit, decided 2026-12-14 (option 2, no migration; another lane owns the migration numbers): the consent stamp (who and when) cannot be cleared without a trigger change, which is a migration. Migration 057's trigger gives a non-owner role two outcomes on an UPDATE: a changed choice stamps the editor and now(), anything else keeps the earlier stamp. So a reset yes reads "no, recorded by the editor, now", and a point that was already all no keeps its earlier stamp. Either way consent is no. Clearing the stamp too is listed for Carson as an open item.

## Scope
- In, server (`server/projects.ts` or `server/customers.ts`, beside `POST /contact-points/:id/consent` at `server/projects.ts:658`):
  - One write that edits the lead's primary contact: name (on `contact`), phone and email (on `contact_point`), each with the row's `revision` (stale → 409 as the other writes answer). Owner/Admin only, the same check the consent route makes (`a.role !== "owner_admin"` → 403), and refused while viewing as another role if the other Owner writes refuse that (follow `tests/integration/a16b-view-as.test.ts`).
  - Validate and normalise the way lead creation does (`server/projects.ts:355-375`: phone digits, email lower case; reuse its helpers). Refuse an empty name.
  - A value change resets consent as the choice above says. Read migration `db/migrations/057_lead_visit_consent.sql:58-101` (the consent stamp trigger) and make the reset pass through it correctly (the `rooftec.consent_answered` setting, or whatever the trigger needs), and note where the stamp ends (see the limit above).
  - The audit trigger records the change (confirm it covers `contact` and `contact_point`; if a job history line is how other lead edits show up, write one the same way).
  - Integration tests (`tests/integration/`): edit name; change phone → consent choices false and the stamp as the trigger gives it; add a missing email; stale revision → 409; a non-Owner role → 403; view-as refused if applicable; a delivery queued before the change then fails its pre-send recheck (recipient changed), proving the engine still guards it.
- In, screen (`app/pages/project/lead/`: bag.ts, the page component, its writes module and words.ts):
  - For the Owner (the same `custEdit` the consent controls use): `canEdit: true`, `readOnly: false`; Edit opens the design's edit form (`editing`), Save calls the new route, a refusal shows the server's sentence as the other Lead sheets do (`docs/changes/2026-12-12-debug-lead-sheet-refusals.md`), offline shows the board's own offline line. Other roles keep today's read-only line (replace "Editing them is not built yet" with a true sentence for them: "The Owner changes these.").
  - After a save that changed a phone or email, a short line says consent for that channel must be recorded again.
  - Words: English and Spanish rows for every new fixed text.
- Out: migrations (none: use existing columns), any other role's write, the Customers page, deliveries, generated files.

## Context pointers
- `app/pages/project/lead/` (bag.ts:370-410, the writes module, words.ts), `app/ui/generated/_pages/Project-Lead.tsx:480-570`, `app/sample/lead-design.ts:260-290`
- `server/projects.ts:340-440,655-690`, `db/migrations/002_leads_projects.sql:95-126`, `db/migrations/057_lead_visit_consent.sql`, `server/deliveries.ts` (`recheckFacts`)
- `docs/spec/data-model.md`, `docs/spec/permissions.md`, `docs/spec/invariants.md`
- Tests: `tests/e2e/a29-lead.spec.ts`, `tests/unit/a29-*.test.ts`, `tests/integration/` (pattern: any consent or lead test there)

## Constraints
- No migration, no new dependency, no generated-file edit. The Lead page's pixel case renders the design's sample logic; do not change the Page component's static markup.
- CLAUDE.md public-data rule: nothing here reads a public source.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `npm run port:check` exit 0
- [ ] `npm run test:integration` passes the new tests when `TEST_DATABASE_URL` is set (CI's database job runs them)
- [ ] `grep -n "not built yet" app/pages/project/lead/bag.ts` finds no contact line

## Open questions
- None; Carson's standing rule: pick the recommended option and note it.
