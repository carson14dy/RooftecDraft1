# Task record: legal 1, legal stops warn with Acknowledge

| Field | Value |
|---|---|
| Task | Legal 1. The legal stops warn with an Acknowledge button instead of stopping the Owner; Montana (unknown-rule-set) jobs are signed and move on with the federal reminder. Brief: `docs/briefs/legal1-warn-dont-block.md`. |
| Approved | Carson, 2026-12-16: "We don't need legal rules. It's just a personal use private app"; chose "Warn, don't block (Recommended): Missoula jobs (real and sample) can be signed and move on. Where a Montana value isn't set, the app shows a warning instead of stopping, and shows the federal 3-day cancellation reminder that applies everywhere. Nothing invents Montana values." Then (relayed by the coordinator): "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"; "I want that for the entire rooftec app as well. Nothing for the owner should be blocked"; "Keep the exceptions". |
| Tier | L (the agreement gate, the cancellation clocks, three migrations). Advisor plan gate passed before the first builder; done gate before the report. |
| PRs | #306 (shared warn and Acknowledge block, migration 341; merged 2026-12-16), and this branch `claude/legal1-warn-dont-block` (migrations 340 and 342, the agreement-area legal stops). |
| Goal | The Owner is never stopped by a legal rule in the agreement area: each one warns, he acknowledges, it is recorded in the job's history, and the action goes ahead. Every clock still runs and shows. South Dakota jobs keep their clocks, notices and paper. |
| Files | Migrations `340_rule_set_warn.sql`, `342_legal_ack_gates.sql`; `server/agreements.ts`, `server/clocks.ts`, `server/deliveries.ts`, `server/export.ts`, `server/sample-job.ts`; `packages/domain/src/{rule-sets,clocks,agreement-gate,agreement-document}.ts`; `app/pages/project/agreement/{Agreement.tsx,bag.ts,data.ts,executed.ts,rule-set.ts,save.ts}`, `app/paper/sample-job-live.ts`; `public/words/{en,es}.json`; tests listed below; docs `docs/spec/{data-model,acknowledge,constants}.md`, `docs/plan/open-items.md`. |
| Effort | Coordinator plus 3 builders, 1 fixer, 1 reviewer, 3 Explore scouts. |
| Wall clock | Not measured. |
| Provider wait, user wait | Not measured. |
| Cost | Not measured. No paid service used. |

## Inventory of legal stops (2026-12-16)

| Stop | Where | Outcome |
|---|---|---|
| Rule set unknown (`rule_set_unknown`) | `server/agreements.ts` preview, prepare, execute | **Acknowledge** `legal.rule_set_unknown` |
| Spanish wording not lawyer-approved, execute | `server/agreements.ts` `refuseSpanishAgreement` | **Acknowledge** `legal.spanish_wording_not_lawyer_approved` |
| Spanish wording, links and deliveries | `server/public-links.ts:362`, `server/deliveries.ts:697,719` | Kept (nothing sends that did not before); executed copies added |
| Hold override: windows open | `server/agreements.ts` release route; `agreement_guard` (342) | **Acknowledge** `legal.hold.windows_open` |
| Hold override: oral notice missing (S24, 16 CFR 429.1(e)) | same | **Acknowledge** `legal.hold.oral_notice_missing` |
| Hold override: signer acknowledgment missing (S24) | same | **Acknowledge** `legal.hold.acknowledgment_missing` |
| Hold computed release (`release_unknown`, `held_until`) | same | Kept; it points to the override |
| Storm-damage notice on a Montana job (SDCL 37-24-51) | `packages/domain/src/agreement-gate.ts` | Not required on an unknown rule set (South Dakota's rule) |
| S49 legal fields at prepare (`required_fields`) | `server/agreements.ts` prepare; db 013 | Kept: impossible (the notice must print them); says what to add |
| `time_zone_mismatch` (CLK-1) | `server/agreements.ts` prepare; db 110/251 | Kept: clock work in another zone |
| `rule_set_changed`, `rules_pack_changed` | `server/agreements.ts` execute, release, cancel | Kept: frozen agreements (void and prepare again) |
| Signature needs the agreement delivered first (`not_delivered`; 16 CFR 429.1(a), e-records) | `server/agreements.ts:1537-1568` (`signatureCheck`); db `agreement_signature_guard` (013:902-908, patched by 310) | **Acknowledge** `legal.signature.not_delivered` (part 3, migration 343): 409 acknowledge_required for that signer and signing time, then recorded; the database guard passes on the press for that signer; the other signature codes stay refusals |
| Execute prerequisites: `signature_missing`, `simulated_only`, `document_mismatch` | `packages/domain/src/agreement.ts:101-129` (`executeCheck`); `server/agreements.ts:1708` | Kept: impossible or record integrity (an agreement with no counting signature; simulated signatures never count, invariant 10) |
| Signature record integrity: `not_a_signer`, `already_signed`, `late_signature`, `version_closed`, `superseded` | `packages/domain/src/agreement.ts:62-90`; `server/agreements.ts:1568` | Kept: state and integrity, not legal rules |
| Price hold at execute and prepare: `expired`, `validity_unknown` (CLK-10) | `packages/domain/src/agreement.ts:116-118`; `server/agreements.ts:1287` | Not legal (a price rule): gates 2 and 3 lanes |
| Notice too long, unprintable text | `server/agreements.ts:451`, `:1180` | Kept: impossible (paper) |
| Oral notice recorded once; simulated signature | `server/agreements.ts:1285`, `:1470` | Kept: record integrity, not a legal stop |
| Cancelled agreement blocks orders | `server/agreements.ts:1727`; db 013 | Kept: the customer cancelled |
| Consent stops on sends (CG5, text and email consent, e-records) | `server/deliveries.ts`; db 014, 058; `server/review-request.ts:85` | Kept: nothing sends that did not before |
| Peddler licence on a door-knock outcome (W6) | `server/canvass/routes.ts`; db `canvass_event_guard` (024, 152, 251, 364; redefined in 370) | **Acknowledge** `legal.canvass.peddler_licence` (part 3, migration 370): the outcome is recorded after the press; the building read lists the press; the phone holds the result until it is acknowledged (open) |
| Permanent do-not-knock | `packages/domain/src/canvass.ts:84`; db `canvass_event_guard` | Kept; open for Carson (recommended: keep; the homeowner's own request). A Do not knock with no reason warns (gates 3, 364) |
| Lien days accepted once (120 days) | `server/api.ts:297-301` | Kept (part 3): accepting the statute's reading once; it stops no work, and another value would not come from constants.md |
| S49 on payment and closeout documents | `server/payment-documents.ts`, `server/payment-inbound.ts`, `server/closeout-documents.ts` | Gates 2 lane |

## Checks and defects

- `npm run typecheck` clean; `npm test` 373 files passed, 6503 tests passed (1 expected fail, 5 skipped, 1 todo), after merging main.
- `npm run secrets:check`, `npm run licenses:check`, `npm run constants:check`: clean.
- Integration (local PostgreSQL 16 + PostGIS, not the CI image): before the main merge, the touched files passed (`legal-ack-gates` 7/7, `a60c-area-clocks` 13/13, `sample-job` 12/12, all `t13-*`, `a33*`, `a15-sweeps*`, `sample-*`, `a36a-production*`, `warning-ack`, `t9-export-restore`). After the last main merge, CI's three database shards (PostgreSQL 18 + PostGIS) passed on `1ceb7b2`; the local full run was stopped unfinished.
- End-to-end (local, `--workers=1`): `a60c-area-clocks`, `a33d`, `a33c`, `sample-walk-front` and the new `legal1-warn-acknowledge` (a Missoula job and a Sioux Falls job through agreement, deposit and the override to production): 37 passed.
- New tests: `tests/integration/legal-ack-gates.test.ts`, `tests/e2e/legal1-warn-acknowledge.spec.ts`; rewritten `tests/unit/a60c-agreement-rule-set.test.ts`, the a60c integration and e2e cases that asserted the old 409.
- Defects found in review and fixed: migrations 340/342 had lost migration 310's sample-purge bypass in `agreement_guard`; a Spanish executed copy could have been handed off; the export omitted `agreement.rule_set`.
- Pixel and canvas gates: not run locally (pinned browser image); no reference re-made.

## Exit lines

None of the rev 17 exit lines is changed by this task; the agreement exit lines' South Dakota behaviour is unchanged (tested by the t13 and a33 files above).

## Open items

See `docs/plan/open-items.md`, "Legal 1: legal stops warn with Acknowledge".
