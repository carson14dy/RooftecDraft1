# Brief: owner6, the licence warning (Carson's answers 1 and 4 of 2026-12-15)

Project: Rooftec
Tier guess: L (the coordinator tiers every agreement-gate change L); the build turned out one page sentence, two word rows and tests
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
An unset City or excise licence number never blocks preparing an agreement; the Owner sees a plain warning on the Prepare card instead. Carson's yes on the receipt's "not set" phone is recorded.

## Why
Carson, 2026-12-15, verbatim "1. No ... 4. yes", to "Should an unset city or excise licence number block preparing an agreement?" and "Does he accept that a receipt prints 'not set' for a missing company phone rather than refusing?".

## Scope
- In: a warning line per unset licence number on the Prepare card (Owner); an integration test that preparing succeeds with both unset and prints "not set"; dated lines in `docs/plan/open-items.md`; item 4's line only.
- Out: the practice-copy gate (`packages/domain/src/agreement-gate.ts`), the legal name, address and phone refusals, clocks, cancellation rights, measured-values-only, any template or stored document, the pixel references.

## Context pointers
- `server/agreements.ts:1072` (the only prepare refusals: legal name, address, phone)
- `app/pages/project/agreement/repin-keys.ts` (`pgPrepText`, the Prepare card's sentence, a re-pinned hole)
- `app/pages/project/agreement/bag.ts` (`prepWhy` disables the button: the warning must not go there)
- `packages/domain/src/agreement-words.ts:69` and `:102` ("not set", "sin definir")

## Constraints
- No pixel reference changes (the sample render does not read `repinKeys`' live values).
- No golden fixture value changes; add tests.

## Acceptance checks
- [ ] `npx vitest run tests/unit/owner6-licence-warning.test.ts tests/unit/a33c-agreement-bag.test.ts` passes
- [ ] `tests/integration/owner6-licence-not-set.test.ts` passes in CI (prepare 201 with both licences unset; footer "City license not set - State excise license not set"; practice-copy reasons unchanged)
- [ ] `npm run typecheck`, `npm test`, `npm run secrets:check`, `npm run licenses:check`, `npm run constants:check` pass
- [ ] With a licence unset, the Owner's Prepare card reads the drawn sentence then "Warning: the City contractor license number is not set. ..." and the Prepare button is still enabled

## Open questions
- None for the build. Counsel may still want the number on every paper; listed in the change note.
