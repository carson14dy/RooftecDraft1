## 2026-12-15: Areas 6b, Missoula "Final" counts toward roof age; Permit required defaults to Yes in the Missoula area

Task record: [docs/tasks/areas6b-missoula-final-permit.md](../tasks/areas6b-missoula-final-permit.md). Branch `claude/areas6b-missoula-final-permit`. No migration.

After areas 6 (#273) merged, Carson answered its three open questions on 2026-12-15 with "Use recommended answers". The coordinator relayed the answers to this lane; this session did not receive them from Carson directly. Item 1 reverses areas 6's "Finaled only" line from earlier the same day.

### What changed
- **Roof age reads the City of Missoula's "Final".**
  - Carson, 2026-12-15: roof age for Missoula also counts the City of Missoula's "Final" status (what its records use) as a finished permit. "Final" and "Finaled" count toward roof age, and "Issued" is read but does not set roof age. Exact matches only; other words stay refused. Sioux Falls rules are unchanged (recommended answer approved; this replaces the "Finaled only" line).
  - `packages/domain/src/permit-tag.ts` has three region-aware rules: `isCompletedWorkIn`, `tagPermitIn` and `finalizedMsIn`. Only a row of the `us-mt-missoula` region reads them differently. Every other row gives exactly what `isCompletedWork`, `tagPermit` and the stored finalize date gave before.
  - `RoofAgeRow` carries the row's `regionKey`.
  - Choices made for Carson, with the A60d recommendation. The store keeps a City of Missoula row with no finalize or issue date and no description, so without these two choices item 1 would change nothing on real rows:
    - a counted Missoula row is dated by its RecordStatusDate (kept in `raw_dates`, now read with the row);
    - a Missoula row of permit type "Roofing" tags Roof.
  - An Owner/Admin tag change still wins. A row with no usable RecordStatusDate stays unknown, never zero.
  - `server/city-routes.ts` (`rowFacts`, used by `permitView` and `roofAgeOf`) and `server/canvass/walk-list.ts` read the rules, so the drawer's permit history, the roof-age route, the job's permit history and the walk list agree. `PERMIT_COLS` adds `raw_dates`, which both views already have.
  - The roof-age route's Missoula reason was "Missoula permit rules are not set yet …". It is now "no City of Missoula roofing permit reads Final or Finaled with its status date; the work may be unpermitted, older or outside the City".
  - Kept as built, the more protective side: the job permit lookup still maps "Final" to no permit state (`cityStatusToState`). A Missoula "Final" row still cannot be saved with "Use these", and it never passes readiness or the close gate by itself. The lookup sheet now shows that row as completed work, the roof-age reading.
- **Permit required starts at Yes in the Missoula area.**
  - Carson, 2026-12-15: "Permit required" defaults to Yes for a new job in the Missoula area (the City and County both require a re-roof permit), and the Owner can still change it per job. Existing jobs are not changed, and the Sioux Falls default is unchanged (recommended answer approved).
  - `permitDefaultForJob` in `packages/domain/src/permit.ts`, used by `server/production.ts`: a job whose area reads the `us-mt-missoula` data region and whose address is in Montana (or names no state) starts at Yes, with the region's authority "City of Missoula" (A60e).
  - Every other job keeps `permitDefaultByAddress`, which is unchanged: Yes for Sioux Falls, Unknown elsewhere.
  - A saved permit record keeps its own value. The default is only the starting value of the first record.
- **Storm-day hour.** Carson, 2026-12-15: the storm-day hour stays the winter hour (5 am Mountain), as built (recommended answer approved). Record only.
- **Records.** Each answer is dated in [open-items.md](../plan/open-items.md) ("Areas 6b"), `permits-lead-source.md` (Montana bullets, item 6, the re-roof research), `docs/tasks/A60d.md`, `A60e.md`, `areas6-missoula-answers.md`, the A60d brief and change note, and `CURRENT_STATE.md`.

### Tests changed on purpose
- `tests/unit/areas6-missoula-statuses.test.ts` is rewritten for the new rule: 13 tests, including roof age from rows in the stored shape, and Sioux Falls unchanged.
- `tests/integration/a60d-montana-refresh.test.ts`: the Missoula roof age at the synthetic "Final" Roofing row is now known, and the no-row reason is Missoula's new reason.
- `tests/integration/a60e-permit-lookup.test.ts`: a Missoula "Final" lookup row is completed work but still unusable, and a Missoula job's defaults are Required Yes with City of Missoula.
- No golden value in `acceptance-pack.md` is involved.

### Open questions
In open-items, "Areas 6b":
- whether the lookup should map Missoula's "Final" to Completed;
- the Kalispell and Hamilton parts of the region, which were not researched;
- the "City of Missoula" authority on a County job.
