# Brief: A20c, Help and the New menu

Project: Rooftec
Tier guess: L (a migration; a notice that reaches the Owner only; a company value)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
Help (P-05) works for all four people: "Message support" stores the message, puts a notice on the Owner's bell and nobody else's, and records it in the audit trail; the "Sent. We answer at …" line shows the company's support contact; the single-key shortcut switch works. The New menu (P-09) lists the items each role may use, and each opens its sheet or, until that sheet's task lands, the existing screen's form.

## Why
Help and New are drawn from the design's sample logic today (`app/shell/popups/live.ts:230-238`, `:289-292`). From here, new pages in production use the new shell, so both must work on real data.

## Scope
- In:
  - Migration `063_support.sql`: a `support_message` table (company, sender membership, topic from the design's three, text 1 to 2,000 characters, created at), append-only, on the house table pattern (forced row-level security, tenant policy, audit trigger so each message is an audit row, append-only and no-truncate, narrow grants, the export and the t9 table list); and the company's support contact (`support_email`, `support_phone`) as append-only company values with who and when, written only by the Owner or an Admin, the same way A18b keeps the legal values.
  - `server/support.ts`: `POST /api/support` (any member; topic and text validated) writes the message and, in the same transaction, a notice through A20a's `notify()` of a new kind `support_message` that reaches the Owner only (the member with `is_owner`, not other Admins), with no message text copied into the notice; `GET`/`PUT /api/company/support-contact` (read: any member; write: Owner/Admin, with history).
  - Help in the office layout: the form (topic, text, Send), the sent line built from the stored contact (reads "Not set" while none is stored), the copy row, the shortcut switch (kept per device as today, `app/shell/hooks.ts`), the key list, the offline table; words in both languages.
  - The New menu: items gated by the access check the design uses (`may(who, 'leads') === 'do'` for New lead, Log a contact, New appointment; New task and New note always), each opening its sheet when it exists and otherwise the existing screen or form (New lead: `/projects/new`); items with neither are left out, not drawn as dead buttons.
- Out: email or text delivery of support messages (costs money / no service; plan says no email is sent); the Settings Company pane (A49); booking contact (A22); building the Log-a-contact and appointment sheets (their own tasks).

## Context pointers
- Plan: `docs/plan/rooftec-app-plan.md` A20c (~line 1469), question 18 (~line 2240), the company values row (~line 2544).
- Design: `design/canvas/v1/_Shell.dc.html` P-05 954-971, logic 6703-6715, `COMPANY` 1876-1878; P-09 1291, items 6758-6765.
- Office stubs: `app/shell/popups/live.ts:197`, `:230-238`, `:289-292`; `app/shell/popups/manager.ts:315-329`; `app/shell/hooks.ts:108-131`; `app/sample/office.tsx:316,393`.
- Notices: `server/notifications.ts` (`NOTICE_KINDS` 65-108, `notify()` 155-170).
- Pattern for company values with history: `db/migrations/060_company_legal.sql` and `server/settings.ts` (A18b, now on main; merge main if it is missing here).
- Pixel cases: `tests/visual/capture.ts:145,153,168,172`.

## Constraints
- No new dependencies; no paid service; no email or text sent. Migrations 063 to 069.
- No real contact details in git: the support contact is typed in the app; the seed and fixtures hold synthetic values only.
- The support notice and the message reach the Owner only; no amount in any answer; key names avoid A15's sweep patterns.
- Words in both language files (A39a). Change note in `docs/changes/`; record `docs/tasks/A20c.md`.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `npm run words:check`, `port:check`, `secrets:check`, `constants:check`, `licenses:check` exit 0
- [ ] `tests/integration/a20c-support.test.ts`: a support message from each role reaches the Owner's bell and nobody else's (not an Admin, PM, Sales, GC or Crew); it is in the audit trail; another company never sees it; the support contact reads "Not set" until the Owner or an Admin sets it, keeps its history, and others are refused the write; A15's sweep passes with the new routes
- [ ] Unit: the shortcut switch turns single-key shortcuts off and on; the New menu lists, per role, exactly the design's items that have a sheet or screen, and each opens it
- [ ] The full local database suite and end-to-end suite pass before the push; the pixel gate for P-05 and P-09 runs in CI

## Open questions
- None blocking. Readings dated in the record: the Owner only (not Admins) receives support notices, as the plan says "the Owner"; the shortcut switch stays per device.
