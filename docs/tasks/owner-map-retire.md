# owner-map part 2: retire the old office map `/map`

- **Task and approval:** started by the coordinator for Carson on 2026-12-14 (Carson, 2026-12-14: a private app for the Owner; no dead ends to the old Cream screens). Standing approval of 2026-11-06.
- **Tier:** M (route and old-file deletes, one link fallback, test re-points; no schema, auth, money or infra). Mission loop: Explore recon, builder, three reviewer passes, three fixer rounds, coordinator checks, advisor at the start and at the end. It grew mid-flight: main made `/planned/:item` redirect-only (PR 240), so the old office shell had no page left and went too; its export panel's multi-part downloads moved to Reports and Settings; the Census notice moved into the New lead sheet. Still tier M (no schema, auth, money or infra).
- **Goal:** no address opens the old Cream map or the old Cream office shell; their parts with no other user are deleted; their behaviour tests run on live pages; nothing the Owner could do there is lost (multi-part export, Census notice).
- **Files:** see the [change note](../changes/2026-12-14-owner-map-retire.md).
- **Effort:** not measured.
- **Exit lines:** none touched.
- **Wall clock:** not measured.
- **Provider wait and user wait:** not measured; no user wait.
- **Cost:** $0 (no paid service).

## Checks
Local, 2026-12-14, on the branch merged with main (and on a scratch merge with the newest main):
- `npm run typecheck`: exit 0.
- `npm test`: 324 files passed, 1 skipped; 6121 tests passed (scratch merge with main).
- `npm run words:check`: every key has its twin; no duplicate keys in either word file. `npm run licenses:check`: current, no copyleft. `npm run secrets:check`: clean.
- `grep -rnP "/map(?![s\w])"` over `app server public`: module paths and comments only.
- CI on `0ffecf6f`: every job green, End-to-end included (the re-pointed `mx2`, `mx4`, `t6`, `t9`, the new `/maps` map-down test).
- Reviewer, pass 1: one BLOCKER and five SHOULD-FIX in the re-pointed tests (a drawer text `/maps` never prints, a lost index-line check, the note test dropped though `/canvass` has a note, a vacuous race test, lowered floors, no map-down test); fixed.
- Reviewer, pass 2 (the old-shell removal): the multi-part export lost its "Download part N of M" buttons, a stale toast, a circular redirect test; fixed. Pass 3 reviewed the export fix itself.
- CI defects fixed on the way: a runner that could not reach github.com (not this code; a new merge re-ran it); the City-match test clicking the typed row before the search answered.

## Open items
- For Carson: the old crew panel's finer photo states (upload percent, "waiting for backup", "original missing on the server") have no live screen; the job Overview's Photos tab shows each photo's stage, "uploaded" or "still on a phone", and opens the original.
- For Carson: the aerial buttons on `/maps` are 32 px tall as the Maps page draws them (`app/pages/maps/MapHost.tsx`), under the old 48 px touch floor; `t6` checks 32.
- Mission step 10: no scribe note was filed to the brain (the lane's records are the change notes and these task records).
