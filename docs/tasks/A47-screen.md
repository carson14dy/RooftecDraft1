# Task record: A47 screen, the Index page

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A47 of the app plan: the Index page at `/index`, on the A47 engine (PR 96). Question 16, answered yes 2026-11-17. |
| Approved | Carson DeYoung: working through the plan's tasks in order without stopping (2026-11-06). The coordinator assigned the A47 screen to the project-frame lane; Carson paused it on 2026-12-10 and it resumed on 2026-12-12. |
| Goal | The Owner and the office read every job, customer, property, document, photo, warranty, retired and deleted record of the company in one place, each role within its scope, and the Owner or an Admin deletes, restores and merges there. |
| Branch | `claude/a47-index-screen`, main merged in at `aced8bf` |
| Files | Server: `server/index-lists.ts`, `server/customers.ts`, `server/authorize.ts` (comments). Page: `app/pages/index/*`, `app/routes/index-page.tsx`, `app/routes.ts`, `app/shell/links.ts`, `public/words/*.json`. Re-pin: `design/canvas/v1/Index.dc.html`, `SHA256SUMS`, regenerated `app/ui/generated/**`. Tests: `tests/integration/a47-index-screen.test.ts`, `tests/unit/a47-index-*.test.ts`, `tests/e2e/a47-index.spec.ts`, `tests/unit/{repin-text-nodes,port-isolation,shell-links}.test.ts`. |
| Migration | None |
| Effort, wall clock, provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or paid tier, no package added. |

## Process
Tier L, coordinator lane:
- **Plan gate (2026-12-10):** the brief was amended there. It was redone on 2026-12-12 after main was merged in, with the advisor: re-prove the re-pin on the merged head, baseline the local database, follow A49 Settings as the pattern, and tighten S2.
- **Tickets and reviews:**
  - S, the server, then S2: A32's held-back rule and the General contractor's customers.
  - A reviewer on S2, which found the customer-panel leak and test gaps. A fixer resolved them.
  - P2, the re-pin. P, the page, built in a worktree.
  - A reviewer on P, with one blocker: Restore failed after a reload. A fixer resolved all five findings.
- **Builder's request:** the page asked for `projectId` on job rows, which the coordinator added.

## Checks
See the change note, [2026-12-12-a47-index-screen.md](../changes/2026-12-12-a47-index-screen.md), "Checks":
- typecheck; unit 4,967;
- database 2,414 in 176 files;
- end-to-end 210;
- the Index pixel cases 11 of 11 at 0 pixels;
- canvas checks 248;
- the document, words, port, secret, constants and licence checks.

**Defects found and fixed before the push:**
- the General contractor's customer panel showed unassigned jobs;
- the held-back check keyed on a label;
- Restore after a reload;
- the older deleted rows not shown;
- Merge without the compare sheet;
- two English-only phrases;
- the merge rail's next pair.

CI on the pull request: recorded in the pull request.

## Exit lines
None of the rev 17 exit lines is touched.

## Open items
In the change note: A45's customer list for the General contractor; the Warranties tab against A32's held-back documents; a central refusal of writes to a deleted job; parts with no source yet.
