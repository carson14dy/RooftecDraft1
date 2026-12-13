# Task record: A36b part 4, the hidden condition and Apply

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A36b part 4 of the app plan: upload of the signed change-order form; Apply (drawn, always off on a practice copy); impact tiles from the newest applied change order; the Hidden condition card and banner; PG-HC quick entry with picked photos; PG-83 offers the hidden_condition kind. Parts: [part 1](A36b-requests.md), [part 2](A36b-pricing.md), [part 3](A36b-changes.md). |
| Approved | Carson DeYoung approved the plan (2026-11-06); the coordinator started this lane (2026-12-13). |
| Tier | L (money, roles). |
| Goal | Record a hidden condition with its photos, show the Owner and crew its state, and let Owner or Admin upload the signed change-order form. Apply stays off on a practice copy. No price is ever shown for a hidden condition. |
| Branch | `claude/a36b-hidden`. PR 217, based on main after PR 216 (part 3) merged. |
| Files | New: `app/pages/project/production/hc-data.ts`, `hc-bag.ts`, `hc-save.ts`, `co-apply.ts`, `co-apply-save.ts`; `app/sample/production-design.ts` (sample board, `@ts-nocheck`). Edited: `app/pages/project/production/bag.ts`, `co-bag.ts`, `co-save.ts`, `co-data.ts`, `data.ts`, `ui.ts`, `Production.tsx`, `words.ts`; `tools/port/port.mjs` (`REWRITTEN`, line 344); tests `rewritten-logic`, `shell-bag`, `kit-design`, `repin-text-nodes`, `sample-addresses`, `signin-logic`. Deleted: `app/ui/legacy/Project-Production.logic.ts`. Tests new: `tests/unit/a36b-hidden-apply-bag.test.ts`, `tests/e2e/a36b-hidden-apply.spec.ts`. Port report `docs/tasks/A1b-port-report.md` is updated (30 to 29 files, legacy 29 to 28), matching `node tools/port/port.mjs --report`. |
| Migration | None. Migration 026 unchanged. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | Not measured |

## Agents and gates
- Builder, reviewer, scribe, coordinator. Review round 1 ran as recorded under Review. Review rounds 2 and 3 as recorded under Review. Advisor gates: see Gates.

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

Checks after review round 2 fixes (final code): `npm test` 318 files, 6,013 passed; `npm run typecheck` clean; `words:check` 7,546 keys in each language; `port:check` 130 files match; unit a36b-hidden-apply-bag, a36b-change-orders-bag, words-screens and a36a-1-production-bag 107 passed; e2e a36b-hidden-apply 4/4 and a36b-change-orders 5/5 on a private PostgreSQL 16; pixel gate Production 1440 and 390 0 different pixels (local browser). In Español "soft decking" reads "tablero blando" (the existing `crew.soft-decking` row).

CI on 43d45eea (the done-gate code): Checks (Node 26), end-to-end, the sample build smoke, the pixel gate (2 shards) and the canvas checks (4 shards) passed in the pinned browser image; the database suite and the setup and stack jobs were skipped by CI's changed-files rule (part 4 changes no server or database file). CI on 00b974f2 (round 1 fixes): 12 passed, 4 skipped.

## Defects
- Review round 1, A: Apply was live; fixed to off on a practice copy.
- Review round 1, C: photos were auto-attached; fixed to a picker, none preselected.
- Review round 1, B: the sample board is the design logic verbatim (`app/sample/production-design.ts`, 85,573 B). It passes port-isolation, design-leftovers and kit-design. It does not follow the A50b-B3b pattern. Recorded as an open item, not fixed.

## Review
- Round 1: A fix needed (Apply live to off); B recorded as open; C fix needed (auto-attached photos to picker); D OK (impact tiles).
- Round 2 (adversarial, browser): no blocker; Apply unreachable, picker honest, no amount to the General contractor, widths clean, build, sample build and sample smoke (798/798) pass. Fix needed: Spanish wording (banner, hidden-condition names, PG-83 prefill, the General contractor's note) and the Apply sheet's repeated materials line.
- Round 3 (spec, records, port rules): no blocker. Fix needed: these records (the port-report line, rounds 2 and 3, open items).

## Exit lines (the whole A36b task, parts 1 to 4; IDs from `docs/spec/README.md`)
- B1.2 Repeated creation is idempotent: passed. A change request submit replays on its key; pricing replays the same version with no second event; two Owners pricing at once give one version; a double-click on submit, price, approve and record sends one request (a36b-change-requests, a36b-pricing, round 2 browser checks of parts 3 and 4).
- B1.3 Records, blobs and exports are company-scoped: passed. Another company's request is 404; the export carries both new tables for the company only (a36b-change-requests; t9-export-restore).
- B1.5 Unauthorized access is denied server-side: passed. Sales, the Project manager and Crew are refused on the route and in the database; the Estimator cannot price a request; the General contractor cannot price, approve, send or apply, and is held to the count rule (a36b-change-requests, a36b-pricing, a15-sweeps).
- C.1 Unknown vs zero and accepted-version immutability: passed. A missing quantity or cost stays null and reads "unknown"; an unpriced request reads "unknown"; accepted versions are untouched (migration 026, FX10 and the T15 change-order tests byte-identical to `9b5a4dd9`, the commit before the task: `git diff --exit-code` exit 0).
- C.2 Customer exports omit internal costs: not run. No customer document or its template changed in A36b.
- C.3 No duplicate messages or events: passed. At most one priced event per request (database guard and unique index); each notice is sent once, inside the transaction, never to the actor (a36b-pricing).
- C.4 Signatures need matching evidence: not run end to end. The signed form uploads (PG-85), and Apply is off on a practice copy, so no change order is accepted from the page.
- F.3 Correct tenant and role access: passed locally (the rows above); pilot use not run.
- F.8 $0 new spend: passed. No paid service, dependency or account was added.
- F.2 (no unresolved customer-visible pricing or version error): not run (pilot).

## Gates
- Advisor plan gate before the first builder (2026-12-13): the PR split, pricing through the prepare route with an unchanged fingerprint, and the local PostGIS setup.
- Advisor done gate before the final report (2026-12-13): the Spanish browser check, byte-identity against the pre-task commit, cents arithmetic, exit lines and the gate record.
- No strike gate: no check failed twice after a fix.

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
- Bare one-word rows translate a typed note that equals them exactly; the words guard checks only rows with placeholders.
- Production has only the Owner pixel case (1440, 390), as A36a shipped it; canvas checks 8 of 10 (2 design detectors need an outside tool). Role-view and first-use cases added by screen-done-production (2026-12-13, `docs/changes/2026-12-13-screen-done-production.md`, six first-screen cases measured on the app side); their reference pictures wait for the re-make with `design-ref/`.
- "Change order life end to end" is tested up to Apply, which is off on a practice copy.
- "Approved" and "valid until" lines not drawn.
- Apply's "schedule after it" lists the server's invoice code only.
