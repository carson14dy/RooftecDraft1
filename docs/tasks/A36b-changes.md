# Task record: A36b part 3, the Change orders card

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A36b part 3 of the app plan: the Change orders card on `/projects/:id/production`, on real data. Part 1: [docs/tasks/A36b-requests.md](A36b-requests.md). Part 2: [docs/tasks/A36b-pricing.md](A36b-pricing.md). |
| Approved | Carson DeYoung approved the plan (2026-11-06); the coordinator started this lane (2026-12-13). |
| Tier | L (money, roles, schema-adjacent). |
| Goal | The card shows each change order's lineage and lets the people whose role allows it submit a change request, price it (Owner or Admin), approve it through the shell's Approve sheet with the changed-price list (P-84), return it (P-41) or withdraw it. A superseded version has no controls. The General contractor sees no dollar figure. |
| Branch | `claude/a36b-changes`. PR 216, stacked on PR 215. |
| Files | New: `app/pages/project/production/co-data.ts`, `co-bag.ts`, `co-save.ts`, `co-dialog.tsx`. Edited: `app/pages/project/production/bag.ts` (+38 lines, only calls `changeOrders()`), `data.ts`, `ui.ts`, `Production.tsx`, `save.ts` (exports `failed`); `public/words/en.json` and `public/words/es.json` (81 keys each); `tests/unit/a36b-change-orders-bag.test.ts` (new); `tests/e2e/a36b-change-orders.spec.ts` (new); `tests/e2e/addresses.ts` (address slot); `tests/unit/a36a-1-production-bag.test.ts` (the old stub assertion replaced); `docs/changes/2026-12-13-a36b-changes.md`; `docs/tasks/A36b-changes.md`; `CURRENT_STATE.md`; `docs/brain-inbox/2026-12-13-a36b-changes.md`. |
| Migration | None. Migration 026 unchanged. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | Not measured |

## Agents and gates
- Builder, scribe, coordinator. Review and fixer rounds, and advisor gate use: not measured in this lane.

## Checks
Measured:
- `npm run typecheck`: clean.
- `npm test`: 317 files, 5,987 passed.
- `words:check`: ok (7,467 keys in each language).
- `port:check`: ok.
- `secrets:check`: ok.
- Byte-identity of migration 026 and FX10 and the T15 change-order tests (`git diff --exit-code`): clean.
- Unit, `tests/unit/a36b-change-orders-bag.test.ts`: 29/29.
- E2E on PostgreSQL 16, run with `ROOFTEC_DB_LOGIN_SECRET` pinned and `--workers=1`, because runs share the local cluster logins:
  - `a36b-change-orders`: 5/5.
  - `a36a-1-production`: 9/9.
  - `a36a-2-permit-site`: 8/8.
- Pixel gate, local Chromium: `page-production-1440x900` and `page-production-390x844`, 0 different pixels each.
- Canvas checks for Production: 8 passed; 2 design-detector checks skipped.
- CI: pending on PR 216. Not measured on this record.

## Defects
- The old stub assertion in `tests/unit/a36a-1-production-bag.test.ts` was replaced to match the card. Not a product defect.

## Exit lines
Not measured beyond the checks above.

## Decisions (2026-12-13, coordinator, recommended readings)
- The Owner's PG-83 also submits a change request: one path for everyone.
- Pricing is a typed final price (PRC-11). The changed-price list therefore always lists PRC-11 on a priced change order. "Every price on this version is a default." is reachable only in unit tests.
- P-41 is a page dialog (`co-dialog.tsx`). No generated block exists for it.
- The General contractor's own cost is not shown on the card.
- Role views: the plan (:1719) withholds the start control from Sales, PM and Crew, over the design's wider list. The General contractor sees no dollar figure, not even his own cost (the design's "Scope change. No amounts are shown here."). Owner and Admin see amounts. PM and Sales see scope only.

## Open items
- Pricing a second request supersedes the first request's unaccepted version. A priced request cannot be priced again. For Carson: is one change order at a time per job the intended flow?
- "Approved" and "price valid until" lines are not drawn, because the change-order read carries no approver or valid-until. Part 4 or a follow-up.
- Español not exercised in a browser on the live card.
- PRC-10 and C14 unset (Carson).
- Practice copy: questions 35 and 47 (Carson). Its "unknown, set by counsel" conditions are unchanged. No send button.
