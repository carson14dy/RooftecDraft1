# A29 T0: the lead read (engine)

2026-12-10, branch `claude/a29-lead-engine`. Brief: `docs/briefs/a29-lead-screen.md`, decision 1. No migration.

## Scope

`GET /projects/:id` (`server/projects.ts`) only (G1 is not part of it, see Decisions):
- **G2.** A `may` block: `manage, consent, leadType, language, historyConfirm, movePin, dnc, logCall, bookVisit`, decided by `can()` and job scope in `mayOnJob()`. A test sends the matching write for each flag and each role and compares.
- **G3.** Names beside ids (ids stay): `calls[].byName`, `contacts[].points[].consentRecordedByName`, `salesLanguageHistory[].changedByName`, `appointments[].arrivedByName`, from `company_member_names()`. A person with no name row gives null.
- **G5.** `soldBy` and `soldByName` beside `leadFrom`, for the Owner or an Admin only (the reader `leadFrom` already has). They also ride on `getProject`'s other answers for that reader.

## Decisions (ours, 2026-12-10)

- coordinator, 2026-12-10: G1 dropped at the done gate as a product-rule change; question for Carson in open items (`docs/plan/open-items.md`, A29). The plan (line 271, row 282) gives the General contractor read on leads, calls and visits, so notes and typed text are served as on main.
- The General contractor's `may` flags are all false: every `project.manage` write but a stage move is refused for him (`job-scope.ts`). His `historyConfirm` follows his grant.
- `dnc` is `customer.stop` plus `customer.read`, and for Sales only on a job they sold or are accountable for (the customer read's own-job rule).
- `consent` is Owner/Admin; `leadType` is the commission lock (Owner/Admin).
- Settled (coordinator, 2026-12-10, review): `may.language` is the Owner, an Admin or the Project manager with `project.manage`, as migration 058 allows only them (brief decision 6: Sales does not change it, even when given `project.manage` through the permission store). Tested with the real revision and a different language so the trigger runs, and with a Sales member granted Pipeline "full".
- Noted (coordinator, 2026-12-10, nit): `may.dnc` is left as it is, on the safe side: it is `customer.stop` plus `customer.read` (plus own job for Sales), and may be true where the do-not-contact write is later narrowed.

## Checks

- `npm run typecheck`: see the task record.
- Integration: `tests/integration/a29-lead-read.test.ts` (new), with the a29, t7, t6, mx2, a15-sweeps and a15-job-scope files.
- Coordinator, 2026-12-10 (CI fix): `may.leadType` is sent only when it is true, which means for the Owner or an Admin. CI's `a15b-commission` test forbids the words "leadType" and "commission" in any answer to a Project manager, General contractor or Crew, so for every other role the key is absent. The screen reads an absent flag as false.
