# Brief: A37 screen, the Closeout page

Project: Rooftec
Tier: L (closing a job is Owner or Admin only; lien dates (clock); the seller's commission line is Owner or Admin only; certificate signature by role)
Skill stack: Feature build, screen port

## Goal
`/projects/:id/closeout` renders inside A28's project frame. It shows the generated `Project-Closeout` page on real data from the A37 engine. On it:
- the General contractor records physical completion and creates callbacks;
- the Owner or an Admin closes the job, records paperwork, and makes the certificate and the warranty;
- the Project manager and Sales read.

## Why
- **The plan.** A37 (`docs/plan/rooftec-app-plan.md:1723-1729`). "Screen done" is at plan :1124.
- **Dependencies.** A12b (PR 53), A31b (PR 122) and A34 are on main. A36a's engine (PR 188) merged on 2026-12-12, and its re-pin (PR 190) is merging. A36a's screens (A36a-1, A36a-2) are not built.
  - The coordinator's message named PR 188 as "A36a production" and ordered A37, then A36b. Whether the coordinator knows the Production screens are unbuilt is not known.
  - A36b ports the Production board's change-order cards and needs `app/pages/project/production/`, so A36a-1 and A36a-2 come before A36b (reading, 2026-12-12).

## Decisions (2026-12-12, recommended options)
- **One rule for certificates and warranties on both pages.** The Closeout page follows the Index (A32's `heldBack`): Sales and the Project manager read the closeout facts and the warranty record, but get no open link to the certificate or warranty document. The Owner, Admins and the General contractor open them. Recorded so this page does not reverse the Index.
- **The re-pin waits for PR 190 to merge,** since both edit `SHA256SUMS`, the manifest, `repin-text-nodes` and the port report.
- **Where a name sits inside a sentence** ("Carson, Allen and Sales"), the whole sentence is the hole, for Español.
- **The sample contact line** ("Lee Novak · (605) 555-0132") becomes a hole that can read "unknown" or be absent for a role that must not see it, with no CSS change.
- **The screen waits for the proof ticket**, which proves each server answer the page needs. If the server lacks one, an engine pull request goes first.
- **The engine** is on main (`docs/tasks/A37-engine.md`, `docs/changes/2026-12-10-a37-closeout-engine.md`). It left the screen, its words and its re-pin to this task, and the hand-over step to A46.
- **The size rule** (plan :1177): `Project-Closeout` page logic is 36,617 bytes, under 40,960. No split.

## Pull requests (one bounded task each)
0. **A37 engine follow-up** (this branch, `claude/a37-closeout-screen`): the brief, the proof tests and the two server fixes above.
1. **A37 re-pin** (P0, its own pull request, from main): `design/canvas/v1/Project-Closeout.dc.html`, with PR 95's rules in full. Literals on the generated board (`app/ui/generated/_pages/Project-Closeout.tsx`):
   - "As of 10:12 am" (:193);
   - "Carson changed this at 10:09 am" (:823, :935, :1037, :1112, :1192, :1260, :1314), reusing the `pgStaleLine` / `pgAsOfText` names from the Production and Materials re-pins;
   - "due Sat Nov 21" (:583), "Mon Dec 14" (:1341);
   - the sample job number "P-1032" (:29, :94, :266, :924, :1181, :1303, :1341);
   - the sample contact and phone "Lee Novak · (605) 555-0132" (:1206);
   - "Carson, Allen and Sales" (:649), "Carson" (:487).

   `sampleSentinels` settles the full list. The design logic returns the old strings, only this pin's hash moves, and the same-Chromium before/after covers every Closeout case. Hole audit as before.
2. **A37 screen** (from main once the re-pin is merged): `app/pages/project/closeout/`, `app/routes/project-closeout.tsx`, `app/routes.ts` (`projects/:id/closeout`), `app/shell/links.ts` (`Project-Closeout` into REPLACED; `OLD_JOB_TAB` :122 and the file map :68), and words in both languages.
   - It follows the Payments and Materials tab pattern (`app/pages/project/payments/`, `app/routes/project-payments.tsx`: bag, data, words, ui, save, repin-keys).

## Server API (engine, on main)
| Design action | Who | Route |
|---|---|---|
| Read the closeout page | `closeout.read`: Owner/Admin, GC; PM and Sales read | `GET /projects/:id/closeout` (`server/closeout.ts:252`) |
| Punch items | `closeout.manage`: Owner/Admin, GC | `POST /projects/:id/punch-items` (:303) |
| Closeout checks | `closeout.manage` | `POST /projects/:id/closeout-checks` (:325) |
| Physical completion, paperwork, close | `closeout.manage`; close is Owner or Admin only | `POST /projects/:id/completion` (:349) |
| Callbacks | `closeout.manage` | `POST /projects/:id/callbacks` (:413) |
| Warranty record | `closeout.manage` | `POST /projects/:id/warranty-records` (`server/closeout-documents.ts:181`) |
| Certificate and warranty documents | `closeout.paperwork`: Owner/Admin | `POST /projects/:id/closeout-documents` (:234); `GET` (:338) |
| Review request and its result | `delivery.handover` | `POST /projects/:id/review-request`, `/result` (`server/review-request.ts:43`, :89) |
| Project summary | `readiness.read` | `GET /projects/:id/summary` (`server/project-summary.ts:27`) |
| Storm watch toggle | A41 | `POST /maps/watched` (`server/map/watched.ts:180,187`) |
| Follow-up task | written by the close | no route (`CLOSEOUT_FOLLOW_UP_DAYS = 30`, `closeout.ts:79`) |

## Proof results (2026-12-12, `tests/integration/a37-closeout-proof.test.ts`)
- **Every clause of plan :1726-1729 now has a named test.** Most are in `a37-closeout-engine`; the proof file adds the missing ones: follow-ups stay drafts, the Admin's certificate, the lien "unknown" for every role, and the two-General-contractor writes.
- **Read per role:**
  - the closeout read answers the Owner, Admins, the Project manager, Sales and the General contractor (Crew 403);
  - each role gets the same close-blocking reasons and wording, with no figure;
  - money goes to the Owner and Admins only;
  - no customer name or phone appears in any closeout, summary or overview body.
- **Lien dates** come from `GET /projects/:id/overview`, which carries them to every role but Crew. The closeout read has none; the screen reads the overview.
- **Completion:** physical completion is `closeout.manage` plus the General contractor's job scope; paperwork is `closeout.paperwork`; close is `job.close`.
- **Two server gaps, fixed in an engine follow-up on this branch before the screen** (decision, 2026-12-12):
  1. with two or more General contractors, even the assigned one could not create a callback;
  2. the closeout read gave the Owner no "job has a seller" fact for the W52 line.
- **Not changed:**
  - reads are not scoped per job (Sales on another seller's job and an unassigned General contractor read the page), as elsewhere in the app;
  - the warranty record (product, color, labor years) is `closeout.manage`, so the General contractor may enter it, since Closeout is "Full" for him;
  - the certificate and warranty documents stay `closeout.paperwork`, for the Owner and Admins.

  "The Owner or an Admin makes the certificate and the warranty" in the Goal means those documents.
- **The certificate and warranty PDFs** open for every reader of the closeout page (`closeout.read`). The page follows the Index rule above and offers no link to Sales or the Project manager. The route itself stays as it is: open item `docs/plan/open-items.md:318`.

## Rules the screen proves (plan :1726-1729)
- **Lien dates.** The lien dates equal the domain's.
  - The deadline counts from the later of the last work day and the last material delivery.
  - It reads "unknown" while neither is recorded.
  - The A36a work-day proposal, once accepted, is a work day like any other.
- **Close-job rule:**
  - only the Owner or an Admin closes;
  - "Warranty: labor years not set" shows while that value is unset;
  - "Permit: final inspection not passed" shows until the permit is Completed or "No permit needed" is recorded, and a finaled date from the City lookup counts like a typed one;
  - the General contractor reads the reason, and the money reason keeps its role rule.
- **W52:** for the Owner and an Admin, a job with a seller shows one line by "Close the job": closing trues up the seller's commission from the actual costs. Nobody else sees it.
- **The certificate's company signature** is offered to the Owner or an Admin only (question 55).
- **Follow-up messages** are drafts for a person to send.
- **Nothing on the page sums money across jobs.** Unknown is never zero.

## Constraints
- **No real values.** Synthetic data only. Carson's studio measurements are the only real figures allowed.
- **Pixel rules (PR 95):**
  - design CSS is frozen;
  - the hole audit;
  - a same-Chromium before/after before the first push;
  - the pixel gate, canvas checks and integration green on the same head;
  - a third pixel-gate failure means stop and report.
- **Isolation.** The page never imports `app/ui/legacy`, `fixtures/canvas` or `app/sample`.
- **No new dependencies.** No migration is expected: the engine has them, and the watch uses A41's. Any migration comes from this lane's block, 106 to 109.
- **Review.** Full three rounds, since roles, clocks and money appear (CURRENT_STATE, tiered review).
- **Records.** For each pull request: a change note, a task record (`docs/tasks/A37-repin.md`, `docs/tasks/A37-screen.md`) and a CURRENT_STATE line.

## Acceptance checks
- [ ] **Re-pin:** `port:check`, `port:verify-canvas`, `repin-text-nodes`, a1a-pin, build plus client-bundle. Every Closeout case at 0 different pixels before and after.
- [ ] **Screen, unit:** values key coverage against the generated page; role views (Owner, Admin, Project manager, Sales, General contractor); no design sample name in the output; lien dates from the server, "unknown" when none.
- [ ] **Screen, integration** (where a server read is extended): each role opens every action the page offers it.
- [ ] **End-to-end as the Owner:**
  - "Close the job" blocked with the permit and labor-years reasons;
  - then closed once they are recorded;
  - the certificate made;
  - the W52 line shown.
- [ ] **End-to-end as the General contractor:** he records physical completion and a callback, sees the close reason, and has no close button and no W52 line.
- [ ] **End-to-end as the Project manager and Sales:** read only.
- [ ] Pixel gate at 1440 and 390, the role views, loading, unavailable and offline states, and Español.
- [ ] `npm run typecheck`, `npm test`, `words:check`, `port:check`, `secrets:check`, `constants:check` and `licenses:check` exit 0. The full database suite and end-to-end on a fresh database pass locally before each push.

## Open items (dated 2026-12-12)
- **With two or more General contractors, the one who creates a callback cannot work it until the Owner, an Admin or the Project manager assigns it, and nothing yet tells them to; the Closeout screen says so on the callback (carried into the screen brief).**
- **The A36a Production screens** (A36a-1, A36a-2) are unbuilt. The coordinator ordered A37 and A36b first.
- **The certificate and warranty rule** for Sales, the Project manager and Crew (`docs/plan/open-items.md:318`, A32's open item). The screen follows `closeout.read` and `closeout.paperwork` as the server holds them.
- **The hand-over step** of the follow-up chain (A46).
