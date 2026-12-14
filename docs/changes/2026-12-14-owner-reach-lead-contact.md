## 2026-12-14: Owner reach, editing the lead's contact

Brief: [docs/briefs/owner-reach-lead-contact.md](../briefs/owner-reach-lead-contact.md). Branch `claude/owner-reach-lead-contact`.

### Scope
- `server/projects.ts`: `POST /api/projects/:id/contact`, Owner/Admin only (403 otherwise; refused while viewing as by the read-only rule). It edits the primary contact in place: `name` with `revision`, `phone` with `phoneRevision`, `email` with `emailRevision`; a missing phone or email is added. Every revision is checked before any write (409 on a stale one); an empty name, a cleared or invalid value, or an empty request is 400; a lead with no contact is 409. A changed phone or email sets that point's choices to false in the same UPDATE, never true; the same value written differently keeps its consent. `GET /api/projects/:id` also returns each contact's `revision`.
- `app/pages/project/lead/`: the Owner gets the design's Edit form and Save; after a reset the page says consent for that channel must be recorded again; a refusal shows the server's sentence. Other roles read "The Owner changes these."
- Words: rows in English and Spanish for each new sentence.

### Decisions
- Carson, 2026-12-14: build with the recommended option; he may change it later. The Owner edits a lead's name, phone and email; a changed or added phone or email starts with no consent (the more protective option).
- Coordinator, 2026-12-14: no migration in this lane, so the consent stamp is left as migration 057's trigger gives it (listed for Carson).

### Checks
- `npm run typecheck`: exit 0. `npm run port:check`: 109 generated files match. `npm run words:check`: 7801 keys in each language.
- `npm test`: 6100 passed, 0 failed on the builder's retry (a first run had 2 files fail and did not reproduce).
- `tests/integration/owner-reach-lead-contact.test.ts` (name edit, phone and email resets, the stamp as the trigger gives it, an added email, stale, roles, view-as, opt-out, a queued delivery's `recipient_changed` recheck): not run locally (no database); CI's database job runs it.
