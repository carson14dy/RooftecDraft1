# Task record: A37 engine follow-up

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A37 of the app plan (`docs/plan/rooftec-app-plan.md:1723-1729`), first pull request of the screen: the proof of the closeout rules and two server gaps the screen needs. |
| Approved | Carson DeYoung: working through the plan's tasks in order (2026-11-06); the coordinator ordered A37's screen next (2026-12-12). |
| Goal | Every closeout rule the page shows is proved by a test, and the server answers what the page needs: the General contractor's callback, and the seller fact for W52. |
| Branch | `claude/a37-closeout-screen`, from main |
| Files | `server/closeout.ts`, `db/migrations/106_callback_gc_assignment.sql`, `tests/integration/a37-closeout-proof.test.ts`, `tests/integration/t15-closeout-api.test.ts`, `docs/briefs/a37-closeout-screen.md` |
| Migration | **106** (this lane's block is 100 to 109; 104 and 105 are A36a's) |
| Effort, wall clock, provider wait, user wait | Not measured |
| Cost | $0 |

## Process
Tier L:
- the plan gate, with the advisor;
- the proof ticket, which named an existing test or wrote one for each clause, and recorded the read per role;
- two gaps found and fixed;
- review rounds as recorded in the pull request.

## Checks
See the change note, [2026-12-13-a37-engine-follow-up.md](../changes/2026-12-13-a37-engine-follow-up.md).

## Exit lines
None of the rev 17 exit lines is touched.
