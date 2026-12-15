## 2026-12-15: owner6, the licence warning (Carson's answers 1 and 4)

Scope: Carson's answers of 2026-12-15 to the open-items lane's questions, verbatim "1. No 2. research what other companies would do. 3. yes 4. yes". This note covers 1 and 4; 2 (a late cancellation) and 3 (the accrual CPA export) have their own notes and pull requests. Brief: [docs/briefs/owner6-licence-warning.md](../briefs/owner6-licence-warning.md); task record: [docs/tasks/owner6-licence-warning.md](../tasks/owner6-licence-warning.md).

Decisions:

- **Carson, 2026-12-15: "1. No": an unset City or excise licence number does not block preparing an agreement.** Preparing never refused on it: the route refuses only for the legal name, the address and the phone (`server/agreements.ts`, `required_fields`), and the Prepare button's blocking list (`prepWhy`) has no licence line. Built: the Owner's Prepare card adds one plain warning per unset number after its sentence ("Warning: the City contractor license number is not set. The contract and the notices print “not set” where it goes; you can still prepare the agreement.", and the same for the State excise licence), English and Spanish rows (`app/pages/project/agreement/repin-keys.ts`, `licenceWarnings`). The sentence and each warning are separate text nodes, so the word walk gives each its own Spanish row.
- **What prints where the number goes (recommended option, taken for Carson):** "not set" (Spanish "sin definir"), as today, on the contract's contractor block and the notice's licence footer. Unknown is not zero: a blank line or an invented number would hide that it is missing. No template, wording version or stored document changes.
- **The rest of the agreement gate is unchanged:** both licences stay practice-copy reasons (`PRACTICE_REASONS`), and the legal clocks, cancellation rights, measured-values-only and unknown-is-not-zero rules are untouched.
- **Carson, 2026-12-15: "4. yes": a receipt prints "not set" for a missing company phone rather than refusing.** Already built (2026-12-14); recorded, nothing added.

Open (for Carson with counsel): whether a contract or notice that prints "not set" for a licence number may be signed with a real customer; the practice-mode rule keeps every agreement a practice copy until Carson lifts it.

Checks:

- `npx vitest run tests/unit/owner6-licence-warning.test.ts tests/unit/a33c-agreement-bag.test.ts`: 2 files, 41 passed.
- `tests/integration/owner6-licence-not-set.test.ts`: needs PostgreSQL with PostGIS (none in this session); CI's database job is its first run.
- `tests/unit/a33c-agreement-bag.test.ts`: the "no approved version" case now sets both licences, so the drawn sentence is still compared whole; no expected value changed.
- No golden fixture value, constants.md value or pixel reference changed.
