# Task record: areas 6, Carson's answers on the Missoula open items

This is the G7 record. It holds measured values only; anything not measured says so.

| Field | Value |
|---|---|
| Task | Areas lane 6: record and apply Carson's four answers on the Missoula open items (the A60d and A60e open items). |
| Approved | Carson DeYoung, 2026-12-15: "Use recommended answers" (the coordinator's four recommended answers), under the owner-only direction of 2026-12-14. |
| Tier | M. The advisor's plan gate came first. The researcher (item 4), the checker and the reviewer were separate agents. |
| Goal | (1) Close the Missoula status question with code, tests and spec agreeing, with no behaviour change. (2) The storm-day words name the area's own zone, with Spanish parity and tests for both areas. (3) Record that CLK-1 stays America/Chicago. (4) Research whether Missoula requires a re-roof permit and record it, building nothing. |
| Branch | `claude/areas6-missoula-answers`, pull request 273. |
| Migration | None (block 300-309 unused). |
| Files | Code: `app/pages/maps/day-words.ts` (new), `app/pages/maps/MapsPage.tsx`. Words: `public/words/en.json`, `public/words/es.json` (seven `app.storm-day-runs-*` rows). Tests: `tests/unit/areas6-storm-day-words.test.ts`, `tests/unit/areas6-missoula-statuses.test.ts`. Docs: `docs/spec/permits-lead-source.md`, `docs/plan/map-toolbar-spec.md`, `docs/plan/open-items.md`, `docs/tasks/A60d.md`, `docs/tasks/A60e.md`, the [change note](../changes/2026-12-15-areas6-missoula-answers.md), `CURRENT_STATE.md`. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0 new spend. CI billed minutes: not measured. |

## Checks and defects
- **Local, on the working tree before the second commit** (the code was the same as the final head):
  - `npm run typecheck` is clean.
  - `npm test`: 353 files and 6,361 tests passed (1 expected fail, 5 skipped, 1 todo, as on main).
  - `words:check` (7,964 keys in each language), `secrets:check`, `constants:check` and `licenses:check` pass.
- **New tests:**
  - `areas6-storm-day-words`: 9 tests. They cover no area, Sioux Falls, Missoula, other zones, the UTC fallback, Spanish for every sentence, the board's tree unchanged for Sioux Falls, and Missoula's popup changed in that one sentence only.
  - `areas6-missoula-statuses`: 3 tests.
- **CI on pull request 273:** recorded in the PR.
- **Pixel references:** the board and the design are not edited, and with no area (the sample build and the pixel gate) the tree is returned as the same object, so no reference changes. Pixel gate and canvas results are in CI.
- **Defects:** none found before review. The reviewer's findings are in the PR.

## Exit lines
- B2.3 Missing or contradictory inputs never become facts: passed. A zone with no row reads the UTC sentence, never Sioux Falls time; "Final" stays not completed.
- Other rev 17 exit lines: not touched.

## Open items
- Carson: the storm-day hour is the zone's standard-time hour (Missoula "about 5 am"; 6 am in summer), as the Sioux Falls sentence reads CST. He may prefer the summer hour.
- Carson: whether a Missoula job's "Permit required" should default to "yes" (the City and the County both require a re-roof permit; [permits-lead-source.md](../spec/permits-lead-source.md), "Missoula re-roof permits").
- Confirm with the City of Missoula: whether the storm page's small-repair exemption applies to every repair, and the current fee. Confirm with Missoula County: any small-repair threshold, and the resolution that adopts the code for one- and two-family houses.
- Counsel: CLK-1 for Montana (it stays America/Chicago until then). LAWYER: MCA 2-6-1017 stays open.
