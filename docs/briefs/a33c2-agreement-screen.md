# Brief: A33c2, the agreement screen, preparing cards

Project: Rooftec
Tier guess: L (agreements, signatures, roles, the cancellation papers)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
`app/pages/project/agreement/` renders the generated Project-Agreement page on live data for preparing and executing an agreement: Prepare the agreement (with the storm and insurance answers), Signers (signed return, notice acknowledgment, attach a signed copy), E-records consent and Contact consent, Oral notice and execution, Void, Company identity and the Agreement record rail, with the role states. It is served at the test address `projects/:id/agreement-next` in the office layout; the old `projects/:id/agreement` screen and every test on it stay as they are (A33d2 switches the route).

## Why
Plan A33 (grep "**A33 · " in docs/plan/rooftec-app-plan.md). Split and card ownership: docs/changes/2026-12-10-A33a.md line 7 and docs/changes/2026-12-13-A33c.md (this task's dated lines). The design has two passes (`app/ui/legacy/Project-Agreement.logic.ts:19-25`): P-1041 (the signing flow, `pg41*` keys) and P-1039 (executed, windows running: `pgOn`, `pgX*`, `pgCan*`, `pgRelMain`). This part owns the P-1041 flow plus the rail; A33d1 owns the clock, hold, override, cancellation cards and the delivery log; A33d2 the route switch and retirement.

## Scope
- In:
  1. Files, copying the payments pattern (`app/pages/project/payments/`, brief `docs/briefs/a34c-payments-screen.md`, record `docs/tasks/A34-screen.md`): `Agreement.tsx` (mounts `Page, PageAfter` from `app/ui/generated/_pages/Project-Agreement.tsx`), `bag.ts` (pure: every `v.*` value from the reads and the server's `can` flags, never a role guess), `data.ts` (client loads: job head as payments does, `GET /api/projects/:id/agreement` (`server/agreements.ts:904`), the company identity read the old `IdentityForm.tsx:58` uses), `save.ts` (pure `planSheet`, `runSheet` with injected fetch, one idempotency key per intent, as payments), `ui.ts`, `words.ts`; `repin-keys.ts` only if needed. Route module `app/routes/project-agreement-next.tsx`, added under the `_office.tsx` layout in `app/routes.ts` beside `projects/:id/agreement`.
  2. Cards and sheets (keys and lines: /tmp/claude-0/s/594241404109/scratchpad/recon-a33-design.md and recon-a33-states.md; old behaviour: recon-a33-old.md):
     - Prepare the agreement (`pg41Prep`, `pgPrepOwner/Sales/Why/Quote/Void`) and PG-50 (names, relation, paper, ownership, storm and insurance answers yes/no/unknown, preview). Posts preview and prepare (`server/agreements.ts:1001,1017`) with `stormAnswer`/`insuranceAnswer` (A33c1). Unknown is the default; nothing is inferred from funding.
     - Signers (`pg41On`, `pg41Sig`, `pg41SigPill`, `pg41Lock`): signed return PG-51 (`POST /api/agreements/:id/signatures`), notice acknowledgment PG-52 (`.../signatures/:sigId/acknowledgment`), attach a signed copy (`POST /api/agreements/:id/returns`, `server/agreements.ts:1194`: Owner/Admin, or Sales on a job they sold).
     - E-records consent (`pg41Cons`, `pg41ConsOn/Go`) and PG-53 (`POST /api/contacts/:id/erecords-consent`); Contact consent lines from the read.
     - Oral notice and execution (`pg41Oral*`, `pg41Until`, `pg41Ban*`, `pg41Ex*`, `pg41Done*`), PG-54 (`oral-notice`), PG-55 (`execute`). Execution refusals show the server's reason words (practice reasons, `spanish_wording_not_lawyer_approved`).
     - Void (`pgVoidOn`, `pgVoidGo`, `POST /api/agreements/:id/void`).
     - Company identity (`pgIdMain`/`pgIdRail`, `pgCo`, `pgCoEdit/Go`) as the old IdentityForm allowed.
     - Agreement record rail (`pgRec*`, `pgDocs` documents list from the read, `pgRecFacts`, `pgAmts`, `pgRules`, `pgSwOn`, `pgPracticeOn/pgPractice` with the practice-copy reasons from the read, `pgSignChip`).
     - Page states: `shPageOk`, deny panel (`shPageDenied`, `shPerm*`), intro (`pgTop`, `pgPayOn/pgPay`, `pgWordOn`, `pgEsOn/pgEs` naming the Spanish refusal), refuse alert (`pgRefuse*`), stale (`kitStale`).
  3. A33d's cards (`pgOn`, `pgX*`, `pgCan*`, `pg41Can*`, `pgRelMain`, `pgOvr*`, `pgDel*`) draw their hidden or first-use state in this part, never sample data.
  4. Fixed job sentences: the generated page hard-codes job facts in some regions (`Project-Agreement.tsx` ~l.404 "acknowledgments 2 of 2", ~l.503 "2 of 2 signed", l.594-601 the P-1039 execution text and "quote v3", l.1072-1081 "No cancellation recorded…", ~l.1518). A region holding a fixed job sentence is never turned on for this part. Check the nesting: if a key this part needs (for example `pgAll`) also turns on a fixed-sentence region, say so and use the payments re-pin precedent (`app/pages/project/payments/repin-keys.ts`, docs/changes/2026-12-10-A34-screen.md) or stop and report; never show a sentence that is false for the live job.
  5. Roles, from the server's flags and docs/spec/permissions.md: Owner/Admin prepare, record, execute, void; Sales read, hand over an approved agreement, attach a signed copy on a job they sold; the General contractor reads the tab with no contract amount (`pgAmts` empty, no amount anywhere in the bag) and no action; Crew and anyone without `agreement.read` get the deny panel.
  6. Unknown is never $0.00 or blank: an unknown amount or date reads "unknown"/"not set" as the read gives it. The bag imports no sample data (`tests/unit/client-bundle.test.ts` stays green). The practice signing page (customer link `/l#t=…`, `app/routes/customer-link.tsx`) is linked from nowhere on this page.
  7. Words: every `t("…")` in both `public/words/en.json` and `es.json` (`npm run words:check`). The Spanish oral-notice script has no stored wording version (`docs/reference/legal/drafts/oral-notice-script-and-record.md`): show no translated script; list it as an open item.
  8. Tests: `tests/unit/a33c-agreement-bag.test.ts` following `tests/unit/a34c-payments-bag.test.ts` (every key defined in every state; role states; each card's states: no agreement, prepared, signing, executed, voided; practice reasons; Spanish refusal named; GC no amount; unknown not zero; sheet bodies including the answers; words in both files; no design sample names such as Lindgren, P-1041, P-1039); `tests/e2e/a33c-agreement.spec.ts` following `tests/e2e/a34c-payments.spec.ts` (Owner prepares with answers, records signatures, acknowledgment, consent, oral notice, executes on `/agreement-next`; GC reads with no amount and no buttons; Sales view; 390 px). Keep every old t13 test.
- Out: A33d's cards and the delivery log's controls; the route switch; retiring old files; server changes beyond a missing read field (say why); migrations.

## Context pointers
- Generated page `app/ui/generated/_pages/Project-Agreement.tsx` (do not edit; `npm run port:check`), logic reference `app/ui/legacy/Project-Agreement.logic.ts` (read for meaning, never import).
- Old screen for behaviour: `app/routes/project-agreement.tsx`, `app/components/agreement/*` (keep `view.ts`, the Quote page imports it).
- Pattern: `app/pages/project/payments/`, `app/routes/project-payments.tsx`, `tests/unit/a34c-payments-bag.test.ts`, `tests/e2e/a34c-payments.spec.ts`.

## Constraints
- No new dependencies. Synthetic data only. Hand-written files at most 30. Record the page-logic bytes this part ports.
- Local database PostgreSQL 16 + PostGIS: `postgres://rooftec:rooftec-dev@127.0.0.1:5432/rooftec`; e2e needs `DATABASE_URL`, `BETTER_AUTH_URL=http://127.0.0.1:3100`, `BETTER_AUTH_SECRET`, `ROOFTEC_DB_LOGIN_SECRET` (any local test values). Run heavy checks one at a time.
- Report cap 15 lines.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `npm run words:check`, `npm run port:check`, `npm run secrets:check`, `npm run build` exit 0
- [ ] `npx vitest run tests/unit/a33c-agreement-bag.test.ts` passes
- [ ] `npx playwright test tests/e2e/a33c-agreement.spec.ts` passes locally (or CI end-to-end green)
- [ ] On `/projects/:id/agreement-next` the Owner prepares, records each signature, acknowledgment, consent and oral notice, and executes; the GC sees no amount and no button
- [ ] `/projects/:id/agreement` is unchanged (old t13 specs pass)

## Open questions
- The Spanish oral-notice script (no stored version).
- Insurance answer from funding (design behaviour; no column).
