## 2026-12-16: gates 3, part A1: leads, projects, the pipeline, customers, inquiries and bookings warn instead of refusing

Lane gates 3. Inventory and plan: [docs/tasks/gates3-owner-never-blocked.md](../tasks/gates3-owner-never-blocked.md). It uses legal 1's shared block ([docs/spec/acknowledge.md](../spec/acknowledge.md), migration 341).

### Why
- Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge".
- Carson, 2026-12-16: "I want that for the entire rooftec app as well. Nothing for the owner should be blocked".
- Carson, 2026-12-16 (relayed by the coordinator): "Keep the exceptions".

### What changed
Each stop below now answers 409 `acknowledge_required` with a warning. Once the Owner presses Acknowledge, the action goes through and the press is recorded (`warning_ack`; the job's History when there is a job).
- **Lead page and new leads** (`server/projects.ts`):
  - a retired lead source (`project.lead_source_retired`);
  - an open job with no accountable person, next action or due date (`project.open_without_next_action`);
  - an accountable person who has left (`project.accountable_not_active`);
  - a lead marked dead or restored with no reason (`project.lead_class_without_reason`);
  - clearing a phone or email (`contact.clear_value`; its consent is cleared with it);
  - moving or cancelling an arrived visit (`appointment.change_after_arrival`; the arrival time stays);
  - marking a cancelled visit arrived (`appointment.arrive_after_cancel`; the visit goes back to proposed, then arrives).

  The Lead page offers these changes for arrived and cancelled visits.
- **Pipeline moves** (`server/pipeline.ts`, `packages/domain/src/moves.ts`):
  - moving a retired job restores it and moves it (`pipeline.move_retired_job`);
  - Lost & Dead without a reason (`pipeline.move_to_lost_without_reason`) and Follow Up before closeout (`pipeline.move_to_follow_up_before_closeout`) retire the job;
  - moving back resets each later done or held stage (`pipeline.move_resets_stage`).

  A retire that an executed agreement refuses answers that refusal before any warning.
- **Customers** (`server/customers.ts`):
  - a merge into a merged customer goes to the root (`customer.already_merged`, `customer.target_merged`);
  - customers merged into the one being merged are re-pointed in the same step, so a merge is still never a chain (`customer.has_merged`);
  - two open jobs of one kind (`customer.open_job_conflict`).

  A retried merge replays. A merge locks the whole group.
- **Inquiries** (`server/inquiries.ts`): a dismissed inquiry is filed after Acknowledge, and the dismissal is cleared in the same step (`inquiry.dismissed`). Dismissing one again replaces the reason (`inquiry.already_dismissed`). Filing forwards Acknowledge to the job's own warnings.
- **Bookings** (`server/tools/calendar.ts`): a declined request can be matched to a job (`booking.match_declined`).
- **Migration 360:** `warning_acknowledged(subject_table, subject_id, key)` is the database half of the block, for a trigger that repeats a converted rule. The server records the press before the write, in the same transaction. `appointment_arrived_guard` (from 078) uses it.
- **Migration 361:** a cleared contact point is stored blank, because `value` and `normalized` are not null. A blank point never matches, is never offered as a send target, and is skipped by every reader (`contact_point_opted_out` and `contact_point_may_contact` from 058; paper-send, deliveries, customers, agreements and review-request readers).
- **Kept (exception 3, the answer says what to add):** no booking contact; a property with no address or pin; a lead with no customer.

### Choices made for Carson ("just do recommended")
- A blank reason after Acknowledge is stored as "No reason given (warning acknowledged)."
- A new lead with no next action is stored as "No next action set (warning acknowledged)." and today as its due date, because both columns are required.
- Moving a job back from Paid resets the Paid stage (it is set by hand, not by the ledger).

### Checks
- `npm run typecheck` clean.
- `npx vitest run`: 373 files, 6505 tests passed.
- Integration on local PostgreSQL 16 + PostGIS: `gates3-leads-projects`, `gates3-move-retire-order`, `a45-customers`, `a19-inquiries`, `a22-calendar`, `a27b-pipeline`, `a29-lead-engine`, `t7-projects`, `owner-finish-lead-sources`, `owner-reach-lead-contact`, `a47-index-screen` and others passed.
- e2e: `a27b-pipeline` 3/3, `a29-lead` 10/10.
- `secrets:check`, `licenses:check`, `constants:check` clean.
- CI on the pushed head before the review fixes: every job green.
