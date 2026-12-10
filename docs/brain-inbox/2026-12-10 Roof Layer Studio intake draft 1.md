---
publish: false
type: session
project: rooftec
date: 2026-12-10
tier: L
status: parked
---
# 2026-12-10 Roof Layer Studio intake, draft 1

**Who:** Explore x3, builder x4 tickets, fixer x1, reviewer x2 passes, checker. Advisor gates: plan (done); done gate pending. Coordinator tiered and accepted. Scribe wrote the records.

**What:** On a job, the Owner or an Admin loads a Roof Layer Studio project file or the pipeline's `detail.json`, previews it, and saves it. The raw file is kept unchanged. Its measurements arrive as draft lines, and a person with `measurement.write` confirms them into measurement rows labelled entered. The studio estimate is internal only.

**When:** 2026-12-10. Branch `claude/studio-intake-draft1`. Latest commits (`git log --oneline -5`): 8073cf9, 8dabeb1, 910e761, 1c367ad, f999f2a. Not merged. Records written uncommitted.

**Where:** repo `RooftecDraft1`, branch `claude/studio-intake-draft1`. Migration `db/migrations/140_studio_intake.sql`; `packages/domain/src/studio-intake.ts`; `server/studio-intake.ts`; `app/routes/project-studio-import.tsx`; tests under `tests/unit` and `tests/integration`; `fixtures/studio/` (synthetic only).

**Why:** Carson, 2026-12-10: the estimates and measurements will come from his studio artifact on the server; implement draft 1. "just do recommended."

**How:**
- Checks: see the change note `docs/changes/2026-12-10-studio-intake-draft1.md`. Final numbers were not measured by the scribe.
- Verify again: `git log --oneline -5`; `npm run typecheck`; `npx vitest run tests/unit/studio-intake.test.ts`; `npm run test:integration` with `TEST_DATABASE_URL` set (local tests ran on PostgreSQL 16; CI uses 18).
- Vault: `../dyt-brain` was not reachable, so this note is parked here. Finish steps (links, CHANGELOG line, check-publish, brain build) were skipped.

## Decisions for Carson's yes
- Confirmed studio values are `entered`, so they print like measured (coordinator, recommended).
- Preset-house numbers are illustrative and never confirmable (coordinator, recommended).
- A 0 from the studio is unknown, confirmable as 0 only per line (coordinator, recommended).
- A whole-roof area is refused when another section has a roof area (coordinator, recommended).
- The estimate is in its own table, visible only to `cost.read` roles (coordinator, recommended).
- The blender-suite format is copied as a field-name and unit shape only, with no code copied (coordinator, recommended).

## Next
- Carson's answers to the open items in the change note (final fields, entered or measured, null versus 0, blender-suite licence).
- A28 model-file link, when `server/project-model.ts` is on main.
- Link the screen from the project pages (A28 and A31a own this).
- E2E test and a browser look at the screen, not done.
