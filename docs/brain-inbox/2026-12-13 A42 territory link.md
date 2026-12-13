---
publish: false
type: session
project: Rooftec
date: 2026-12-13
tier: M
status: parked
---
# 2026-12-13 A42 territory link

**Who:** coordinator (tier, plan, one advisor call before writing; no strike gates). Builder work by the coordinator's own edits; checker ran typecheck, unit tests, words check and secrets scan; reviewer found no issues. Scribe wrote this note (unchecked: anything not in the coordinator's summary).
**What:** the "Rename or reassign a territory" link on `/canvass` is removed. The old `/map` Canvass tab never renamed or reassigned a territory (it only created territories and set `retired: true`), so the link was a dead end. No control was built. The `/canvass` nav-guard allowlist is now empty.
**When:** commits `34b8a50b` (remove the link) and `309ad0d1` (task record's local check results) on branch `claude/a42b-territory-link`. Pull request 218 is open. Merge and CI state: not reported (unchecked).
**Where:** repo `RooftecDraft1`, branch `claude/a42b-territory-link`. Files: `app/pages/canvass/CanvassPage.tsx`, `values.ts` and `routes/canvass.tsx` (comments), `tests/unit/nav-guard.test.ts`, `tests/e2e/a42-canvass.spec.ts`, `public/words` en and es (row removed), `docs/plan/a51-inventory.md`, `docs/briefs/maps-retire-old-map.md`, `CURRENT_STATE.md`, `docs/changes/2026-12-13-a42-territory-link.md`, `docs/tasks/A42-territory-link.md`.
**Why:** the remaining blocker in the A51 inventory was `/map?tab=canvass`. A42b (Canvass board, pull requests 148 and 154), A42a-2 (Storm Atlas walk list, pull request 147) and A42c (160, 163, 166) were already merged, so neither was rebuilt.
**How:** the server's `PATCH /territories/:id` already accepts `name` and `assignedTo`, so the gap is UI only. Checks: typecheck, 6020 unit tests, words check and secrets scan all passed (checker). Reviewer: no findings. Verify again with `npm run typecheck`, `npm test`, `npm run words:check` and `npm run secrets:check`.
**Lesson:** before building a replacement for an old screen, check that the old screen actually has the function. Task records can repeat a false premise.

## Decisions for Carson's yes
- Remove the link and build no territory rename or reassign control, because the control design is open. Proposed by the coordinator after an advisor call.

## Next
- Carson to decide the territory rename and reassign control design, including whether reassigning a territory moves its buildings' assignments.
- Open items for Carson (from the summary): CNV-1 to CNV-10; Project manager canvass rights; 3 km storm radius and smallest hail size; mailing-address slot in the drawer; where the property page lives.
- Merge PR 218 once CI is green on its head (the merge rule in CLAUDE.md applies).
