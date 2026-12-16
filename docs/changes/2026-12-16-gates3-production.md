## 2026-12-16: gates 3, part D: work days, production, readiness sign-off and closeout warn instead of refusing

Lane gates 3. Inventory: [docs/tasks/gates3-owner-never-blocked.md](../tasks/gates3-owner-never-blocked.md). It uses the shared block ([docs/spec/acknowledge.md](../spec/acknowledge.md)) and `warning_acknowledged()` (migration 360).

### Why
- Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge".
- Carson, 2026-12-16: "I want that for the entire rooftec app as well. Nothing for the owner should be blocked".
- Carson, 2026-12-16 (relayed by the coordinator): "Keep the exceptions".

### What changed
- **Work days and production** (migration 368). Each warns, then goes through:
  - a second open work-day proposal (the unique index becomes a plain index);
  - an inactive crew member on a work day, a schedule entry or a work-order decision;
  - a schedule move or cancel with no reason (stored blank, since the reason's check allows only its listed values);
  - No permit needed with no reason (stored "No reason given (warning acknowledged).");
  - a site review on a cancelled install entry. A replaced entry stays a concurrency refusal.
- **Readiness sign-off** (migration 369, `packages/domain/src/readiness.ts` `SIGNOFF_WARNING_CODES`): one warning per not-ready line in this lane's scope: the materials, crew, work order, schedule and site lines, and a missing work order or install entry. The agreement, pre-start payment, permit and crew-document lines stay refusals, for the other lanes. A sign-off with no work order or install entry stores them as empty, so both columns now allow null.
- **Closeout** (migration 369). Each warns, then goes through:
  - physical completion with an open punch item or a stage with no uploaded photo;
  - a callback before the original is physically complete.

  The sample job warns the same way (it is the Owner's practice job).
- **Kept as refusals (choices made for Carson):**
  - **A work day before the agreement is executed, and a completion day in the future or before the work began.** Both feed the lien clock, a legal rule left to legal 1.
  - **A confirmed schedule date with no note.** The note is the evidence of the confirmation, and readiness reads it.
  - **Exception 3, says what to add:**
    - a certificate before physical completion (it prints the completion day);
    - a warranty before its facts;
    - a review result with no request handed over;
    - a work order before the agreement is executed (no accepted contract version exists).

### Functions redefined (other lanes: copy from these)
- `work_day_guard`, `schedule_entry_guard`, `site_review_guard`, `work_order_version_guard`, `work_order_acceptance_guard` (368).
- `readiness_signoff_guard`, `completion_record_guard`, `project_callback_guard` (369).

### Checks
- `npm run typecheck` clean; `npx vitest run` 6530 passed; `words:check` ok.
- Integration on local PostgreSQL 16 + PostGIS, all passed: `gates3-production-warnings` 9, `a36a-production` 49, `t15-crew-sql` 25, `t15-closeout-api` 14, `t15-closeout-sql` 46, `t15-readiness-api` 25, `t15-readiness-sql` 27, `a35a-schedule-bodies` 10.
- e2e: `a36a-1-production` 9, `a36a-2-permit-site` 8.
- A reviewer pass. It compared each redefined function with its live definition, and its findings are fixed or kept as refusals above.
