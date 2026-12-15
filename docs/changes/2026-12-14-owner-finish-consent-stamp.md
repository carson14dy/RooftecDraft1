## 2026-12-14: Owner finish, a changed phone or email clears the consent stamp

Branch `claude/owner-finish-consent-stamp`. Closes item 2 of "Owner reach: editing the lead's contact" in the open items.

### Scope
- `db/migrations/190_consent_stamp_reset.sql`: `contact_point_consent_stamp()` (057) now, when an UPDATE changes `normalized` and the request did not answer consent (`rooftec.consent_answered` not `on`), sets the three choices false and leaves `consent_recorded_by` and `consent_recorded_at` null, whichever writer changed the value (the contact route is the only one today; review follow-up). An answered request that changes the value stamps its answer. Recording consent later stamps afresh as before; an unrelated later update (the same number written differently) does not refill the stamp. The table owner's exemption is unchanged. `contact_point` keeps its `contact_point_audit` trigger, so who changed the value stays in `audit_event`.
- `server/projects.ts`: the contact route's LIMIT comment now describes the cleared stamp. No behaviour change in the route.
- `tests/integration/owner-reach-lead-contact.test.ts`: a changed value leaves a null stamp (a yes that was reset and a no that was already recorded); a same-number edit keeps the stamp; recording consent afterwards stamps the recorder.
- The lead page already reads a null stamp as "How we know: not recorded" and the channel as unknown; no words changed.

### Decisions
- Carson, 2026-12-14: build with the recommended option; he may change it later. A changed phone or email clears the consent stamp (the more protective option).

### Checks
`npm run typecheck`, integration files and `npm test` pass; details in the task record.
