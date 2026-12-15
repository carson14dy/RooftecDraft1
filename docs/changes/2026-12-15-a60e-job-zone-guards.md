## 2026-12-15: A60e, quote, delivery and canvass days in the job's or area's zone

Brief: [docs/briefs/a60e-missoula-follow-ups.md](../briefs/a60e-missoula-follow-ups.md), item 1 (branch `claude/a60e-trigger-zones`).

### What changed
- **Migration 251:** `area_time_zone(company, area)` and `project_time_zone(company, project)` (the area's zone, else the company's; the order A60c's job zone uses). Three guards are redefined from their definitions as of migration 220 with only the zone expression changed: `estimate_version_guard` (approval day, acceptance day) and `delivery_guard` (link expiry day at insert; the link's `expires_at` at handoff) read the project's zone; `canvass_event_guard` (peddler licence last day) reads the zone of the area the event is tagged with.
- **Server:** the writers agree with the guards. `holdDays` (valid-until at approval) takes the project; the version read's `today` and `approved_day` are in the job's zone; the handoff's `signed_link.expires_at` is `local_midnight_after(day, project_time_zone(...))`.
- A job or event with no area, and a Sioux Falls job (area zone equals company zone), read exactly what they read before.

### Kept on the company zone, by decision
`commission_rate_guard`, `completion_record_guard`, `pilot_record_guard`, `agreement_guard`, `deadline_clock_guard`, `work_day_guard`, `material_day_guard`, CLK-1 and `time_zone_mismatch`.

### Open
The canvass phone's and licence page's "current" flag (`server/canvass/routes.ts`, `server/canvass/phone.ts`) still reads the company zone: it is a per-person display, not per building.
