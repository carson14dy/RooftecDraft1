## claude/a48b-speed-wiring...origin/claude/a48b-speed-wiring

# Task record: A48b follow-up, the Reports board draws the A48a part 3 figures

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A48b follow-up: the Reports board draws the A48a part 3 figures (sections to approved PDF, draft against measured), tier M (a few files, no schema, no migration) |
| Approved | Carson DeYoung, 2026-11-06: working through the plan's tasks in order. Brief `docs/briefs/a48b-speed-wiring.md` |
| Goal | The `/reports` board draws the W1 sections-to-approved-PDF median from the engine's `medians.sectionsToApproval`, and draws draft against measured as a figure and as a per-roof table. Draft against measured leaves REPORTS_UNDRAWN; coverage stays off |
| Files | `app/pages/reports/values.ts` (TimersBody gains the new row fields and optional `medians`; new figures `sections-pdf` (Quote group) and `draft-measured` (Field group); new draft table `pgDraft`), `app/pages/reports/client.ts` (`loadDraftMeasured`), `app/pages/reports/ReportsPage.tsx`, `tests/unit/reports-values.test.ts`, `tests/unit/reports-parity.test.ts`, `tests/e2e/a48b-reports.spec.ts`, brief `docs/briefs/a48b-speed-wiring.md` |
| Branch | `claude/a48b-speed-wiring`. Pull request 205. Commits `eff58943` (brief), `5815a618` (board), `3e32237e` (review fixes) |
| Effort | Tier M. Agents: Explore (recon), builder, reviewer, fixer, scribe; checks run by the builder and the fixer. No advisor gate (tier M) |
| Wall clock, provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. Model usage is Carson's own |
| Golden fixtures | None changed (`fixtures/` and `docs/spec/acceptance-pack.md` untouched). The 5-minute pass mark is the exit table's (`docs/spec/c-asphalt.md`, "Sections-to-PDF time (median)") |
| Exit lines | T17 partly passed: the exit table's sections-to-PDF median now draws on the board from stored events. Coverage, on-roof minutes and the route-only stages stay open |

## What was built
- **Sections to approved PDF (Quote group):** shows the engine's `medians.sectionsToApproval` as "N min (J quotes): Met" or "Not met", met at 5 minutes or less. With no events it reads "unknown: no events yet" with no median, never 0. The 5-minute pass mark is the exit table's ("Sections-to-PDF time (median)", `docs/spec/c-asphalt.md`).
- **Draft against measured, figure (Field group):** "N of M logged" over the non-excluded roofs with both areas known. No accuracy claim. A refused read shows "Owner only." (only Owner/Admin request it, since the page asks only at `may.reports` "full"). A failed read shows the part's cannot-be-shown wording.
- **Draft table (`pgDraft`):** one line per in-scope roof. The difference is measured minus draft, signed, and "0.00" for zero. It reads "not measured" only when there is no measured area, and "unknown" when only the draft is missing.
- Draft against measured is taken off REPORTS_UNDRAWN. Coverage stays off.

## Checks
| Check | Result |
|---|---|
| Unit `tests/unit/reports-values.test.ts` | 133 passed (first run), then 91 passed after review fixes |
| `npm run typecheck` | Clean |
| `npm test` | 307 files, 5770 tests passed |
| E2E `tests/e2e/a48b-reports.spec.ts` | 11 passed (local PostgreSQL 16, `BETTER_AUTH_URL=http://127.0.0.1:3100`). Covers sections-pdf "Met" with "(1 quote)", draft-measured "0 of 1 logged", and the table's real cells |
| CI on PR 205 | Green on a107947d (2026-12-13): Changed files, Checks (Node 26), End-to-end (Playwright) and the sample build smoke. The database, pixel gate and canvas jobs were skipped: the PR touches none of their file groups (`scripts/ci-changes.mjs`, planned from the merge commit against main) |

Verify again: `npx vitest run tests/unit/reports-values.test.ts tests/unit/reports-parity.test.ts`, then `npm run typecheck`, then `npm test`. For the e2e: `npm run test:e2e -- tests/e2e/a48b-reports.spec.ts` with `DATABASE_URL` and `BETTER_AUTH_SECRET` set.

## Defects
- Review: SHOULD-FIX. The difference cell read "not measured" when only the draft was missing. Fixed in `3e32237e`: it reads "unknown".
- Review NITs, fixed: the failed-read wording, the zero sign ("0.00"), and a weak e2e assertion.

## Parity test exemptions
`tests/unit/reports-parity.test.ts` exempts only the sample-specific `how` of sections-pdf and draft-measured, and the `pass` of draft-measured.

## Open items
- Approved to sent, approved to signed and capture to durable stay route-only: the design draws no row for them.
- Photo durability has no board row. Its pass mark is the wipe-before-backup test.
- Coverage still has no definition (Carson).
- On-roof minutes have no stamp (Carson).
- Areas show in sq ft; the design's sample uses squares (coordinator).
- See `docs/plan/open-items.md`, "Board parts with no route".
