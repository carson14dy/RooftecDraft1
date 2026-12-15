---
publish: false
type: session
project: Rooftec
date: 2026-12-15
tier: L
status: parked
---
# 2026-12-15 A60d, Montana public data per area

**Who:** a coordinator lane (tier L, mission skill), started by the main coordinator session. Agents: Explore x1, builder x3 (T1 migration, T2 server, T3 UI), reviewer x2, fixer x2, checker x1. Advisor gates: plan, done.
**What:** each data region names its parcel and permit sources. The Owner refreshes the Missoula area's Montana State Library parcels and City of Missoula roofing permits from Settings → Areas, by named fields only, with no mailing columns. Sioux Falls keeps its whole-layer City copy unchanged, and readers keep regions apart.
**When:** 2026-12-15, branch `claude/a60d-montana-public-data`, PR #263, with main merged in twice (A60b).
**Where:** repo RooftecDraft1.
- Migration: `db/migrations/220_public_sources.sql`.
- Server: `server/public-sources.ts`, `server/city-data.ts`, `server/city-routes.ts`, and the readers in `server/map/drawer.ts`, `server/canvass/walk-list.ts`, `server/canvass/phone.ts` and `server/permit-lookup.ts`.
- App: `app/pages/settings/AreaSourcesPane.tsx`.
- Records: `docs/tasks/A60d.md`, `docs/changes/2026-12-15-a60d-montana-public-data.md`.
- Cost: $0.
**Why:** Carson, 2026-12-14: the focus moves to Missoula (Kalispell to Hamilton), Sioux Falls stays, and storage is "Tagged by area".
**How:** decisions, with reasons:
- Scope the readers in the same PR, before any Montana row loads, because Montana and Sioux Falls OBJECTIDs collide (advisor plan gate).
- Only `us-sd-sioux-falls` may be copied whole, enforced by type, runtime and a database check (CLAUDE.md public-data rule).
- No owner mailing columns or DescriptionOfWork are requested, because of MCA 2-6-1017 and the risk of free-text contact details.
- No domain rule change, so Missoula roof age stays unknown, because which statuses count is Carson's rule.
- Open: Missoula statuses and dates (Carson); LAWYER on MCA 2-6-1017; the cadastral layer's monthly OBJECTID churn; the UTC−6 date rule on Missoula dates.
