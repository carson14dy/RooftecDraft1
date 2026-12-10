# A29 T0: the lead read (engine)

2026-12-10, branch `claude/a29-lead-engine`. Brief: `docs/briefs/a29-lead-screen.md`, decision 1. No migration.

## Scope

`GET /projects/:id` (`server/projects.ts`) only:
- **G1** (extended by the coordinator, 2026-12-10, same reasoning as call notes: plan row 299 keeps typed sentences from the General contractor because they can carry an amount). A General contractor reads no call note, no `outcomes[].note`, no `appointments[].confirm_note` and no `salesLanguageHistory[].note` on a job that is not assigned to him (`jobFacts().assignedToActor`). The call stays listed with its time, person and outcome; the `note` key is absent, not null. Contact details are unchanged. A company with one General contractor gets the same answer: the read follows the assignment, not the count.
- **G2.** A `may` block: `manage, consent, leadFrom, language, historyConfirm, movePin, dnc, logCall, bookVisit`, decided by `can()` and job scope in `mayOnJob()`. A test sends the matching write for each flag and each role and compares.
- **G3.** Names beside ids (ids stay): `calls[].byName`, `contacts[].points[].consentRecordedByName`, `salesLanguageHistory[].changedByName`, `appointments[].arrivedByName`, from `company_member_names()`. A person with no name row gives null.
- **G5.** `soldBy` and `soldByName` beside `leadFrom`, for the Owner or an Admin only (the reader `leadFrom` already has). They also ride on `getProject`'s other answers for that reader.

## Decisions (ours, 2026-12-10)

- The General contractor's `may` flags are all false: every `project.manage` write but a stage move is refused for him (`job-scope.ts`). His `historyConfirm` follows his grant.
- `dnc` is `customer.stop` plus `customer.read`, and for Sales only on a job they sold or are accountable for (the customer read's own-job rule).
- `consent` is Owner/Admin; `leadFrom` is the commission lock (Owner/Admin).
- Settled (coordinator, 2026-12-10): encounter-outcome notes, the visit's confirm note and the language-change note are withheld from a General contractor on an unassigned job, as call notes are. The assigned General contractor and every other role read them.
- Settled (coordinator, 2026-12-10, review): the typed free text on the job itself (`next_action`, `lead_source_other`, `lead_class_reason`, `retirement_reason`) follows the same rule. A General contractor reads it only on a job assigned to him, on `GET /projects/:id` and on each row of `GET /projects`; otherwise the keys are absent, not null (`withoutTypedText()` in `server/projects.ts`). Every other role reads it as before. Open: `GET /pipeline` (`server/pipeline.ts`), `GET /properties/:id` (`server/properties.ts`) and the other lists still carry `next_action` to a General contractor; they are outside `server/projects.ts` and were not changed here.
- Settled (coordinator, 2026-12-10, review): `may.language` is the Owner, an Admin or the Project manager with `project.manage`, as migration 058 allows only them (brief decision 6: Sales does not change it, even when given `project.manage` through the permission store). Tested with the real revision and a different language so the trigger runs, and with a Sales member granted Pipeline "full".
- Noted (coordinator, 2026-12-10, nit): `may.dnc` is left as it is, on the safe side: it is `customer.stop` plus `customer.read` (plus own job for Sales), and may be true where the do-not-contact write is later narrowed.

## Checks

- `npm run typecheck`: see the task record.
- Integration: `tests/integration/a29-lead-read.test.ts` (new), with the a29, t7, t6, mx2, a15-sweeps and a15-job-scope files.
