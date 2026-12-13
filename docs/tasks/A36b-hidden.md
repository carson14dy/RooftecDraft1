# Task record: A36b part 4, the hidden condition and Apply

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A36b part 4 of the app plan: upload of the signed change-order form; Apply (drawn, always off on a practice copy); impact tiles from the newest applied change order; the Hidden condition card and banner; PG-HC quick entry with picked photos; PG-83 offers the hidden_condition kind. Parts: [part 1](A36b-requests.md), [part 2](A36b-pricing.md), [part 3](A36b-changes.md). |
| Approved | Carson DeYoung approved the plan (2026-11-06); the coordinator started this lane (2026-12-13). |
| Tier | L (money, roles). |
| Goal | Record a hidden condition with its photos, show the Owner and crew its state, and let Owner or Admin upload the signed change-order form. Apply stays off on a practice copy. No price is ever shown for a hidden condition. |
| Branch | `claude/a36b-hidden`. PR 217, based on main after PR 216 (part 3) merged. |
| Files | New: `app/pages/project/production/hc-data.ts`, `hc-bag.ts`, `hc-save.ts`, `co-apply.ts`, `co-apply-save.ts`; `app/sample/production-design.ts` (sample board, `@ts-nocheck`). Edited: `app/pages/project/production/bag.ts`, `co-bag.ts`, `co-save.ts`, `co-data.ts`, `data.ts`, `ui.ts`, `Production.tsx`, `words.ts`; `tools/port/port.mjs` (`REWRITTEN`, line 344); tests `rewritten-logic`, `shell-bag`, `kit-design`, `repin-text-nodes`, `sample-addresses`, `signin-logic`. Deleted: `app/ui/legacy/Project-Production.logic.ts`. Tests new: `tests/unit/a36b-hidden-apply-bag.test.ts`, `tests/e2e/a36b-hidden-apply.spec.ts`. Port report `docs/tasks/A1b-port-report.md` is updated on the code branch (30 to 29 files, legacy 29 to 28) and is not edited in this lane. |
| Migration | None. Migration 026 unchanged. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | Not measured |

## Agents and gates
- Builder, reviewer, scribe, coordinator. Review round 1 ran as recorded under Review. Advisor gate use: not measured in this lane.

## Checks
Measured before review (round 1 not yet run):
- `npm run typecheck`: clean.
- `npm test`: 318 files, 6,008 passed.
- `words:check`: 7,536 keys in each language.
- `port:check`: 130 files match.
- `secrets:check`: clean.
- `npm run build` and `npm run sample:build`: ok.
- Unit `a36b-hidden-apply-bag`: 20 passed.
- E2E `a36b-hidden-apply`: 4/4; with `a36b-change-orders`, `a36a-1` and `a36a-2`: 26/26.
- Pixel gate: 1440 and 390, 0 px different.
- Canvas: 8 passed, 2 skipped (before the last merge).

Checks after review round 1 fixes (final code): `npm run typecheck` clean; `npm test` 318 files, 6,009 passed; `words:check` 7,542 keys in each language; `port:check` 130 files match; unit a36b-hidden-apply-bag 21/21; e2e on a private PostgreSQL 16 (`BETTER_AUTH_URL=http://127.0.0.1:3100`, pinned `ROOFTEC_DB_LOGIN_SECRET`, `--workers=1`, `--trace off`): a36b-hidden-apply, a36b-change-orders, a36a-1-production and a36a-2-permit-site 26/26 (the Owner flow ends with Apply off, the version still approved or issued, the contract total unchanged at $9,250.00; the GC links the one photo he chose); pixel gate Production 1440 and 390 0 different pixels (local browser); Production canvas checks 8 passed, 2 skipped (design detectors). The impact-tile e2e for an applied change order is gone because nothing can be applied on a practice copy; unit tests cover the tile logic.

## Defects
- Review round 1, A: Apply was live; fixed to off on a practice copy.
- Review round 1, C: photos were auto-attached; fixed to a picker, none preselected.
- Review round 1, B: the sample board is the design logic verbatim (`app/sample/production-design.ts`, 85,573 B). It passes port-isolation, design-leftovers and kit-design. It does not follow the A50b-B3b pattern. Recorded as an open item, not fixed.

## Review
- Round 1: A fix needed (Apply live to off); B recorded as open; C fix needed (auto-attached photos to picker); D OK (impact tiles).

## Exit lines
Not measured beyond the checks above.

## Decisions (2026-12-13, coordinator)
- Apply stays off on a practice copy. The brief's table had listed it live; plan :1722 and the design govern. The server's accept route keeps no practice-copy gate, because the T15 change-order tests that must stay byte-identical rely on it.
- Photos are chosen by the person.
- Impact tile wording: non-Owners read "the applied change order" with no number; Materials, Dates and Invoices read "Check … against change order vN".
- The sample board decision above.

## Open items
- Practice copy and Apply (questions 35 and 47, Carson). A dated decision would switch Apply on.
- The server's accept route has no practice-copy gate.
- The sample board is the design logic verbatim; A50b-B3b pattern not followed.
- PRC-10 and C14 unset (Carson).
- Español not exercised in a browser for part 4.
- "Approved" and "valid until" lines not drawn.
- Apply's "schedule after it" lists the server's invoice code only.
