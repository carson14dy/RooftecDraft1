# Task record: A37 engine, closeout and warranty (server side only)

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The engine-only parts of A37 (Stage 7, the Closeout tab). The screen waits for A36a. Brief: `docs/briefs/a37-closeout-engine.md` |
| Approved | Tier L, under Carson DeYoung's standing approval (2026-11-06) and the coordinator's queue (2026-12-10). Plan gate: advisor, 2026-12-10; it passed on the third call |
| Goal | What the Closeout page needs from the server and is not yet on main: a follow-up task on close, a review request as a draft a person sends, and tests for the close rules, the close gate, the lien dates and the W52 line |
| Branch | `claude/a37-closeout-engine` from main `00df124`. Brief `9805cb6`, build `80c0661`, review fixes `22e7049`, main merged at `7183a30`, done-gate fixes `57fc1aa` |
| Migration number | 103 (`review_request`), lane block 100 to 109. It references only tables from before 103 |
| Level of done | Local task (engine). The page is not built |
| Effort | Not measured |
| Wall clock | Brief committed 2026-12-10 13:43:17 UTC; review fixes committed 14:20:36 UTC. That is commit to commit, about 37 min. The session's own start and end were not measured |
| Provider wait, user wait | Not measured. No user wait |
| Cost | Not measured. No package or paid service was added |
| Exit lines | **B1.5** (unauthorized access is denied server-side): passed. The role tests cover the route and the database for close, paperwork completion, the certificate and the review request. **F.3** (correct tenant and role access): passed, by the same tests. **C.6** (readiness and closeout are traceable): passed for what this task touches. A review request and the follow-up task are audited rows, and the review request is in the job history and the export. **C.3** (no duplicate messages or events): passed. A replayed close writes no second task, a replayed hand-over or result writes no second row, and the app sends nothing |

## What was already on main

These were already built:
- the watched-address migration (A41);
- the close gate's permit reason (A12a);
- the lien dates from the domain (T14, A12a);
- the `job.close` and `closeout.paperwork` locks (A12a, A14).

This task added tests for them; no guard changed.

## Agents and gates

- **Recon:** Explore ×1, then the coordinator's own reads of the design's Closeout logic, the hand-over path and the task table.
- **Plan gate:** advisor, three calls. The first two did not pass:
  - The watch is a person's toggle, not automatic.
  - The follow-ups are a task and a review request.
  - The hand-over path is bound to a document.
  - There is no stored hand-over.
  - The close is already locked.
  - A role test must use the permission-store grant, not only the default role.
- **Builder, reviewer, fixer:** one builder (E1), one reviewer, one fixer round.
- **The reviewer's findings, all fixed:**
  - Missing text consent passed.
  - The follow-up write could roll back the close.
  - Four checks had no test.
  - The result route could race.
- **Coordinator fix:** the City-field guard's allow list gained the A37 test, which reads a synthetic `SYN-` permit.

## Checks

| Check | Result |
|---|---|
| Local, `npm run test:integration` at `7183a30` | 168 files, 2,295 tests passed |
| Local, `npm test` at `7183a30` | 4,346 passed, 1 failed: the City-field guard's allow list, fixed in the next commit and rerun 5 of 5 |
| Local, typecheck, `secrets:check`, `constants:check`, `licenses:check` | Passed |
| `tests/integration/a37-closeout-engine.test.ts` | 27 of 27 at `57fc1aa`. With t15-closeout-api, t15-closeout-sql, a21, a45, t9-export-restore and a47-purge: 198 of 198 |
| CI | Recorded in the pull request |

## Decisions

All dated 2026-12-10 in the change note:
- the storm watch is a toggle, served by A41's routes;
- the review request has its own table, a departure from the Files line, with the hand-over's consent rule;
- the 30 days is a named constant;
- D46's hand-over step waits for A46;
- a review request may be handed over before the close;
- the review request names one phone number and checks that number's consent, as the hand-over path checks its chosen point. The first build checked any of the customer's numbers; the done gate corrected it.

## Open items

- The Closeout screen, its words and its re-pin (after A36a).
- The hand-over step of the follow-up chain (A46).
