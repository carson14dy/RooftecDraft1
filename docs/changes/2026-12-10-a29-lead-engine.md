## 2026-12-10: A29, the lead engine (visit arrived, consent recorded, sales language)

- **Scope:** A29 of the app plan ([record](../tasks/A29.md)), the engine only; the `Project-Lead` screen and the New lead sheet are deferred. New:
  - migration `057_lead_visit_consent.sql`: a visit gains `arrived_at`, `arrived_by` and a confirm note. The server sets "arrived" once. An arrived visit cannot be cancelled and its times cannot move, in the route (409) and in the database. A contact point gains `consent_recorded_by` and `consent_recorded_at`, stamped by a trigger only when a person answers the consent question. An unanswered box stays unknown and "not recorded" (invariant 6);
  - migration `058_sales_language.sql`: the job's sales language (`en` by default, or `es`; W40) and the append-only `project_sales_language_change` history. A database check at commit makes the job's language match its latest history row. Only the Owner, an Admin or the Project manager changes it, in the route and the database. It also adds two functions. `contact_point_opted_out` finds an opt-out on the same contact, the merge group, or the same kind and normalized value in the company. `contact_point_may_contact` is the one rule for whether text or email is offered: it needs consent, and it is false after any opt-out or any customer stop (`stop_text_at`, `stop_email_at`) in the merge group;
  - in `server/projects.ts`: `POST /appointments/:id/arrived`; the confirm note; `POST /contact-points/:id/consent` (Owner or Admin); `POST /projects/:id/sales-language` (a note after the first save); `mayText` on the job read from the shared rule; "Lead from" on the read for the Owner or an Admin only;
  - the agreement send form's text and email rows use the same rule (`server/agreements.ts`). Send time (`server/deliveries.ts`) also refuses an opt-out on another job with the same number;
  - the export carries the new table and columns.
- **Dated decisions:**
  - 2026-12-09, Carson (through the coordinator): Rooftec is single-user for now; the Owner's work comes first. A Sales person changing the language on his own jobs (plan, sixteenth round) is not built.
  - 2026-12-09, coordinator: A29's engine-only parts go ahead before A27a and A28. The screen waits for them.
  - 2026-12-10, under "just do recommended": a language change on a retired job stays allowed, like the job's other edits.
  - 2026-12-10, our reading: a Sales person may answer consent when he creates the lead; only the Owner or an Admin changes it afterward.
- **Legal audit:** whether a customer's stop and an opt-out on one job must block text and email on every job with the same number or address. The rule here blocks them; send time already did for stops.
- **Open items:** under "A29" in `docs/plan/open-items.md`.
- **Checks:** typecheck, unit tests and the database suite (1,729 of 1,730 locally; the one failure is `t14-work-day` test 1, local only), three review rounds.
- **CI fix (2026-12-10):** the A47 purge guard classifies `project_sales_language_change` (migration 058) as "other records": it is append-only history, so a job that holds a language change refuses a delete for good (`server/index-delete.ts`). Found by `tests/integration/a47-purge.test.ts` on CI; it and `a29-lead-engine.test.ts` pass locally, 79 of 79.
