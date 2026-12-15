## 2026-12-15: A60e, quote, delivery and canvass days in the job's or area's zone

Brief: [docs/briefs/a60e-missoula-follow-ups.md](../briefs/a60e-missoula-follow-ups.md), item 1 (branch `claude/a60e-trigger-zones`).

### What changed
- **Migration 251:** `area_time_zone(company, area)` and `project_time_zone(company, project)` (the area's zone, else the company's; the order A60c's job zone uses). Three guards are redefined from their definitions as of migration 220 with only the zone expression changed: `estimate_version_guard` (approval day, acceptance day) and `delivery_guard` (link expiry day at insert; the link's `expires_at` at handoff) read the project's zone; `canvass_event_guard` (peddler licence last day) reads the zone of the area the event is tagged with.
- **Server:** the writers agree with the guards. `holdDays` (valid-until at approval) takes the project; the version read's `today` and `approved_day` are in the job's zone; the handoff's `signed_link.expires_at` is `local_midnight_after(day, project_time_zone(...))`.
- A job or event with no area, and a Sioux Falls job (area zone equals company zone), read exactly what they read before.

### Kept on the company zone, by decision
`commission_rate_guard`, `completion_record_guard`, `pilot_record_guard`, `agreement_guard`'s `time_zone_mismatch` check, `deadline_clock_guard`, `work_day_guard`, `material_day_guard`, CLK-1.

### Open
The canvass phone's and licence page's "current" flag (`server/canvass/routes.ts`, `server/canvass/phone.ts`) still reads the company zone: it is a per-person display, not per building.

### Readers moved and kept (review round 1)
Principle: a quote or change-order `valid_until`, a delivery's `link_expires_on` and a link's expiry are days of the job's zone (`project_time_zone`), so every reader that compares them uses it. The sweep read every function in a database migrated to this branch (`pg_get_functiondef` over all 120-odd public functions, by any path to a zone: `time_zone`, `at time zone`, `local_midnight_after`, `current_date`, the `*_day` helpers) and every `server/` and `app/` query that names a zone, `valid_until`, `link_expires_on` or `expires_at`.

Moved (migration 251; each body is the live definition with only the zone expression changed, diffed):
- `delivery_recheck`: quote `expired` (`valid_until`) and `link_expired` (`link_expires_on`), at handoff; `delivery_guard` calls it. Was the company's zone, so the guard disagreed with itself.
- `link_paper_current`: the change-order branch's `valid_until` check.
- `agreement_guard`: the `expired` check on `valid_until` at insert. The `time_zone_mismatch` check stays on the company zone.
- `server/public-links.ts` (`readLink`, the page): `today`, `expires_day` and the zone's name ("Eastern daylight time" etc., not a fixed "Central") read the job's zone; `signedAt` stays on the company zone (a signing instant, not a day compared).
- `server/paperwork-dates.ts`: the "Quote valid until" row keeps a quote whose last day is on or after its own job's day (was the company's day).
- `server/agreements.ts` agreement page `today` (the day a link's last day is held to): the job's day.
- `app/pages/project/agreement/Agreement.tsx` and `save.ts`: the Send panel's and the execute sheet's "the link's last day cannot be in the past" use the job's day (`linkToday`, optional; absent it is `today`).

Already the job's zone (migration 251 or earlier work): `estimate_version_guard`, `delivery_guard`, `server/quotes.ts` (`today`, `approved_day`, expired), `server/change-orders.ts` (`holdDays`; accept check via the version's `today`), `server/deliveries.ts` (every link-expiry day uses the version read's `today`; `local_midnight_after` with `project_time_zone`), Payments, Quote and Agreement pages' `todayIn(now, timeZone)` (the job's zone prop).

Kept, and why:
- `server/pipeline.ts:94`, `server/tools/common.ts` `companyToday` (tasks, calendar feed, activity, website, closeout lien day, `paperwork-dates` lien/clock days), `server/dashboard-cards.ts`, `server/reports.ts`, `server/crew-records.ts`, `server/inquiries.ts`: company days compared with next-action, task, report or crew days, never with a quote, link or delivery day.
- `server/tools/calendar.ts:269` (`day_ahead`), `deadline_clock_guard`, `server/lien.ts`, `server/materials.ts`, `server/payments.ts`, `server/payment-documents.ts`, `server/commission.ts`, `commission_rate_guard`, `completion_record_guard`, `pilot_record_guard`, `work_day_guard`, `material_day_guard`, `server/change-orders.ts:185` (executed day), `server/closeout.ts:458`: the agreement's zone of record or company bookkeeping days (clocks, execution, work and material days, closeout, commission, pilot); no quote or link day is compared.
- `canvass/routes.ts:104` and `canvass/phone.ts` licence "current": per person, see Open.
- `resolve_signed_link`, `signed_link_guard`, `agreement_signature_guard`, `evidence_guard`: compare `expires_at` (a timestamp) with `now()`, so no zone enters.
- `local_midnight_after(day, zone)`: takes the zone as an argument; its callers pass the job's.
- No view, policy, check constraint, default or index reads a zone with these columns.
