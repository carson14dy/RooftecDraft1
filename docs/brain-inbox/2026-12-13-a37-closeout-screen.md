---
publish: false
type: session
project: Rooftec
date: 2026-12-13
tier: L
status: shipped
---
# 2026-12-13 A37 closeout screen

**Who:** Explore, checker, three builders, two fixers, reviewer (three rounds plus a re-check), scribe. Advisor gates: plan (go); done gate: see PR.

**What:** A37, the Closeout page, at `/projects/:id/closeout`. It draws the generated Project-Closeout board on the job's real closeout read. The Closeout tab in the project frame now leads there. Storm-watch switch live. Review hand-over line shown. Warranty and certificate links by role.
- PR 201, branch `claude/a37-closeout-page-2`.

**When:** 2026-12-13. Lane time 06:45 to about 07:35 UTC. Head commit: `e2966791` at the time of writing (the rebuilt work is commit `d8ef45f8`, made on top of main `267599ae`; PR 201).

**Where:** repo RooftecDraft1. Files: `app/shell/ProjectFrame.tsx`, the closeout route and screen components, server closeout, review-request and watch routes, `packages/domain` (`gcMayWriteJob`), tests named in the task record. Record: `docs/tasks/A37-screen.md`. Change note: `docs/changes/2026-12-13-a37-closeout-screen.md`. Brief: `docs/briefs/a37-closeout-screen.md`.

**Why:** Plan A37 (the Closeout tab). Roles, the close-job rule, the lien clock and the commission line go live on the page.

**How:**
- Review: round 1 three should-fix, round 2 pass, round 3 two should-fix, all fixed.
- Checks: typecheck clean; `npm test` 4,534 unit tests passed; `words:check` 7,119 keys; `port:check` 131 files; eight integration files pass on local PostgreSQL 16.16 + PostGIS 3.4.2; CI on `19549235` green.
- Verify again: `npm run typecheck`, then `npm test`.
- Cost $0. Effort, provider wait and user wait: not measured.

## Decisions for Carson's yes
- The pre-start amount: plan figure or the A15 figure. Proposer: (unchecked; open question from the coordinator).
- Whether "ask to move" means the General contractor's work-day proposal. Proposer: (unchecked).
- Who receives the readiness notice. Proposer: (unchecked).

## Next
- No result sheet on the board yet, so logging the review result stays a notice.
- Old certificate and warranty versions have no PDF link.
- Export warranty pack, "Not required" registration, call log and walkthrough photo remain notices.
- `GET /projects/:id/watch` needs a Sales own-job check (the watch write is unscoped too).
- Español and offline states covered by unit tests and existing pixel cases only; no new screen e2e.
