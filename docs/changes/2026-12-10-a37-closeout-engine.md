# 2026-12-10: A37 engine, closeout and warranty (server side only)

Brief: `docs/briefs/a37-closeout-engine.md`. The screen (`app/pages/project/closeout/`) waits for A36a.

## What was already on main

The parts the lane brief named were already on main:
- the watched-address migration (`150_watched_address.sql`, A41);
- the close gate's permit reason (`packages/domain/src/closeout.ts`, A12a);
- the lien dates, read from the domain (`server/lien.ts`, T14 and A12a);
- closing limited to the Owner or an Admin (`job.close`);
- paperwork completion and the certificate limited the same way (`closeout.paperwork`).

## Scope

- **Follow-up task on close** (`server/closeout.ts`). Closing the job writes one Tools task, "Follow Up: check in with <customer name>, 30 days after closing", linked to the job.
  - **Due:** the close day plus `CLOSEOUT_FOLLOW_UP_DAYS`, in the company's time zone.
  - **Who gets it:** the job's seller while active; else the accountable person while active; else the Owner; else any active Owner or Admin. A person whose role is now General contractor or Crew is skipped, so the customer's name reaches only a role that may see it.
  - **It never fails the close:** the write sits behind a savepoint, and the close answer carries `followUp: null` with a plain `followUpReason` if it fails or finds nobody.
  - **Where it shows:** in the assignee's default Tools list (created if they have none), through A21's own `GET /api/tools/tasks`. No other member lists it.
  - **Repeats:** a replayed close writes no second task.
  - **Callbacks:** a callback job gets its own task.
- **Review request** (migration 103 `review_request`, `server/review-request.ts`). A draft the person sends from their own phone; the app sends nothing.
  - **Routes:** `POST /projects/:id/review-request` hands it over (Owner or Admin, the Project manager, Sales on their own jobs). `POST /projects/:id/review-request/result` logs the result once (left a review, said not now, no answer, or typed words).
  - **One chosen number:** the hand-over names one `contactPointId`, which must be a phone number of the job's customer (else 400). It is refused (409) when the job is opted out, when the customer stopped texts (merged customers included, `mergedStops`), or when that one number's text consent is not yes. This is the hand-over path's rule (`POST /deliveries` checks the point it was given) through the same `suppressionReason`. Another number of the same customer that consents does not count.
  - **Handed to:** the follow-up person (the same chain as the close task), who sends it from their own phone; handed by the caller. If the chain finds nobody, the caller.
  - **Storage:** the table has row-level security and the audit trigger, and its rows are never deleted. It is in the export, the job history ("Review request", kind Customer) and the delete-for-good classification.
- **Tests** (`tests/integration/a37-closeout-engine.test.ts`):
  - **Who does what:** the General contractor records physical completion and creates a callback. Closing, paperwork completion and the certificate and warranty are refused for the General contractor, the Project manager and Sales. The permission store also refuses to give the Project manager or Sales Closeout "Full", by role or by person, so the lock cannot be opened (question 55).
  - **The close gate:** the permit reason clears on a typed finaled date, on a City lookup finaled date or on "No permit needed". The labor-years reason lists while the value is unset. The General contractor reads the reasons with no amounts.
  - **Lien dates:** the later of the last work day and the last material delivery, "unknown" while the 120 days is not accepted, and physical completion stops the count.
  - **W52:** the commission basis is absent for every role but the Owner or an Admin.

## Decisions and readings (2026-12-10, coordinator, recommended option)

- **Storm watch:** a person's toggle on the Closeout page (design `pgStormGo`), served by A41's routes `POST /maps/watched` and `POST /maps/watched/:id/stop`. No watch starts by itself on close.
- **The review request gets its own table.** This departs from the plan's Files line ("follow-up drafts through the existing hand-over routes"): the hand-over path's `delivery` row always belongs to a document version and needs one to three files, and a review request has neither. It runs the hand-over path's consent and stop rule.
- **30 days** is the design's own number. constants.md has no line for it, so it is one named constant for Carson to overrule.
- **D46's "the person their hand-over names"** is left out of the follow-up chain, because there is no stored hand-over until A46.
- **A review request may be handed over before the job closes**, as the design's Follow-up card allows; migration 103's header says the same.

## Open items

- The Closeout screen, its words and its pixel re-pin wait for A36a.
- Once A46 stores hand-overs, the follow-up chain gains "the person their hand-over names".

## Checks

See `docs/tasks/A37-engine.md`.
