# Task record: A35 order settings (the Materials order's supplier and pick-up or delivery)

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The engine behind the Materials screen's Place order, Supplier card and Pickup/Delivery control: append-only choices of supplier and fulfilment for an order. Engine only. |
| Approved | Carson DeYoung: working through the plan's tasks in order (2026-11-06). The materials lane was authorized through the coordinator (2026-12-10). |
| Brief | [docs/briefs/a35-order-settings.md](../briefs/a35-order-settings.md); change note [docs/changes/2026-12-10-a35-order-settings.md](../changes/2026-12-10-a35-order-settings.md) |
| Branch | `claude/a35-order-settings`, from main (not pushed) |
| Migrations | 121 (the lane's block is 120 to 129) |
| Files | `db/migrations/121_material_order_setting.sql`, `server/materials.ts`, `server/export.ts`, `docs/spec/data-model.md`, `tests/integration/a35-order-settings.test.ts`, `tests/integration/t9-export-restore.test.ts` |
| Tier | L (money-adjacent: purchase lock, lien delivery day) |
| Effort, wall clock, provider wait, user wait | Not measured |
| Cost | $0: no paid service, no package added, no outside call |

## Checks

| Check | Result |
|---|---|
| `npm run typecheck` | passed |
| `npm test` | 205 files passed, 1 failed, 1 skipped; 3,597 tests passed, 1 failed. The failure is `tests/unit/font-host.test.ts`: `node_modules/@fontsource/ibm-plex-sans` is not installed in this worktree. It is not a file this task touched |
| `secrets:check`, `constants:check`, `words:check` | passed (1,929 files; constants 0.6; 4,488 keys in English and in Spanish) |
| `licenses:check` | stale in this worktree only: its `node_modules` lacks the packages' licence texts, so `npm run licenses` rewrites `THIRD_PARTY_NOTICES.md` shorter (182 production packages, no copyleft). That output was not committed. No dependency changed |
| Database suite, local PostgreSQL | 11 files, 194 of 194 tests: a35-order-settings (9), a35-materials, a15-sweeps, t9-export-restore, t15-materials-api, a11-purchase-lien-costs, a14-roles, plus t15-schema, t15-tenancy-roles, a12b-roundtrip and t15-materials-sql |

`tests/integration/a35-order-settings.test.ts` covers: Owner and General contractor write while the hold is on and a purchase is still refused; Sales, Project manager and Crew refused in the route (403) and the database; stale head, replay and key reuse; fulfilment refused on a pickup or delivery order; one setting row in the purchase's own transaction, none when the hold refuses it, none on a replay; (migration 121's locks, replaced by 122: supplier after a purchase or invoice, fulfilment after a delivery; now both change until the order is complete, with the boundary in test n: an unknown quantity, an unreordered shortage and no lines stay open, a reorder completes the original, a return never reopens); refused on a cancelled agreement; the delivered default (a lien day for delivery, none for pickup); a reorder copying the effective values; another company refused.

## Review and gates

- **Plan gate:** passed 2026-12-10. **Done gate (advisor), 2026-12-10:** passed on PR 124 (7309d42): CI green on every job, review round 2 passed; merged 450c919.
- **Review round 1 and its fixes (`2a41150`, merged in PR 115):** the delivered default is read under the order's lock (test k); a replay of a finished Place order writes no setting row, and another body on its key is still 409 `key_reused` (tests e and l); the reorder reads the effective values under the lock.
- **Locks follow-up (migration 122, [change note](../changes/2026-12-10-a35-order-settings-locks.md)):** supplier and fulfilment change until the order is complete (`order_complete`), as the design's controls do. Tests changed: a change after a delivery, a purchase or an invoice is allowed; refused once complete (test m). Test m also shows a back-dated Owner delivery on an order set to delivery is 400 `invalid`, not a database error. Test k went red with the effective read moved before the lock (`expected 'delivered_to_site' to be 'picked_up'`) and green again after restoring it.
- **Done gate of PR 124:** a second Place order on a bought order writes its choice or is 409 `stale_revision` with nothing bought (optional `expectedSettingId`); the materials answer carries `complete` per order (test o).
- **CI on `6982a8d`:** all green (Checks on Node 26, three integration shards on PostgreSQL 18, end-to-end, pixel gate, canvas checks). The `font-host` failure and the stale licence list seen locally were this worktree's `node_modules` only.
- **Local run of the locks follow-up:** typecheck passed; `npm test` and the six database files are in the change note.

## Open items for Carson

- May the General contractor's delivery to site write the lien delivery day? Recommendation: yes, only the day the event trigger writes for an event he recorded; a direct `material_day` insert stays Owner/Admin. Until then his delivery saves with no stated receipt and no day, as on main (A14.md:92).
- Nothing clears a supplier.
