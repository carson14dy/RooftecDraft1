# Task record: areas 6b, Missoula "Final" counts toward roof age; Permit required starts at Yes in the Missoula area

This is the G7 record. It holds measured values only; anything not measured says so.

| Field | Value |
|---|---|
| Task | Areas lane 6b: build Carson's answers to the three areas 6 open questions. |
| Approved | Carson DeYoung, 2026-12-15: "Use recommended answers". The coordinator relayed this to the lane after #273 merged; this session did not receive it from Carson directly. |
| Tier | M with an advisor gate (a roof-age rule and a permit default). The advisor's plan gate came first. The checker and the reviewer were separate agents. |
| Goal | (1) Roof age for a City of Missoula row counts "Final" and "Finaled", never "Issued"; other words are refused; Sioux Falls is unchanged. (2) Permit required starts at Yes for a new job in the Missoula area; saved records and Sioux Falls are unchanged. (3) Record that the storm-day hour stays the winter hour. |
| Branch | `claude/areas6b-missoula-final-permit`, pull request 276. |
| Migration | None (block 300-309 unused). |
| Files | Domain: `packages/domain/src/permit-tag.ts` (`isCompletedWorkIn`, `tagPermitIn`, `finalizedMsIn`), `permit.ts` (`permitDefaultForJob`), `roof-age.ts`. Server: `server/city-routes.ts` (`rowFacts`, `PERMIT_COLS` with `raw_dates`, the Missoula unknown reason), `server/canvass/walk-list.ts`, `server/production.ts`, `server/permit-lookup.ts` (a live row carries `raw_dates`). Tests: `tests/unit/areas6-missoula-statuses.test.ts` (rewritten), `tests/integration/a60d-montana-refresh.test.ts`, `tests/integration/a60e-permit-lookup.test.ts`. Docs: [change note](../changes/2026-12-15-areas6b-missoula-final-permit.md), `docs/plan/open-items.md`, `docs/spec/permits-lead-source.md`, `docs/tasks/A60d.md`, `A60e.md`, `areas6-missoula-answers.md`, the A60d and A60e briefs and change notes, the areas 6 change note, `CURRENT_STATE.md`. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0 new spend. CI billed minutes: not measured. |

## Checks and defects
- **Local, before the review fixes** (checker):
  - `npm run typecheck` is clean.
  - `npm test`: 354 files and 6,374 tests passed (1 expected fail, 5 skipped, 1 todo).
  - `words:check`, `secrets:check`, `constants:check` and `licenses:check` pass.
  - `npm run build`, then `npm run draft:check:prod`, passes (259 files, 11 sentinels).
  - No end-to-end test pins a Missoula permit default or roof age.
- **Local database tests**, on PostgreSQL 16.16 with PostGIS 3 (installed in this container): 35 files and 489 tests pass. The files are every integration file matching a10, a15, a41, a42, a60, canvass, city, permit, walk, drawer, t15-production, table-guard and t9-export, including the two updated files (29 tests).
- **After the review fixes:** typecheck is clean, and `areas6-missoula-statuses` plus `a60e-permit-lookup` (unit) give 25 tests passing.
- **New and changed tests:**
  - `areas6-missoula-statuses`: 14 tests. They cover Missoula and Sioux Falls statuses, the lookup's state words, the Roofing tag, the RecordStatusDate day (including one a date cannot hold), roof age from rows in the stored shape, a tag change winning, the permit history line, and the job permit default.
  - `a60d-montana-refresh`: Missoula roof age is now known for the synthetic "Final" Roofing row, and the reason when there is none is Missoula's own.
  - `a60e-permit-lookup`: a "Final" row is completed work but unusable, and the Missoula defaults are Required Yes with City of Missoula.
- **CI on pull request 276:** recorded in the PR.
- **Review:** no blocker. Fixed:
  - this missing task record;
  - "Superseded" pointers on the older lines (open items, the areas 6 change note, the A60e record, brief and change note);
  - a live lookup row now carries `raw_dates`, so it shows the RecordStatusDate like the stored copy;
  - a RecordStatusDate a date cannot hold stays unknown instead of failing the page.
- **Pixel references:** no screen, design or style file changed.

## Exit lines
- B2.3 Missing or contradictory inputs never become facts: passed. A Missoula row with no usable RecordStatusDate leaves roof age unknown, and roof age stays labelled "inferred".
- Other rev 17 exit lines: not touched.

## Open items
- Carson: whether the job permit lookup should also map Missoula's "Final" to Completed. It is kept unmapped, because mapping it would let "Use these" save such a row and could pass readiness line 4 and the close gate.
- Carson: the `us-mt-missoula` region reaches Kalispell (Flathead County) and Hamilton (Ravalli County), which were not researched. A Montana job there in the Missoula area also starts at Yes, with the authority "City of Missoula".
- Carson: a Missoula County job outside city limits gets the authority "City of Missoula" (A60e); the County is the right office there.
