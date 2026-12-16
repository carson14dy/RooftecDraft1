## 2026-12-16: legal 1, the shared warn and Acknowledge block

Lane legal 1, first piece. Spec: [docs/spec/acknowledge.md](../spec/acknowledge.md). Task record: [docs/tasks/legal1-warn-dont-block.md](../tasks/legal1-warn-dont-block.md) (filed with the lane's second PR).

### Why
- Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge".
- Carson, 2026-12-16: "I want that for the entire rooftec app as well. Nothing for the owner should be blocked".
- Carson, 2026-12-16, on the three recommended exceptions: "Keep the exceptions". Sign-in security (lockout, two-factor) stays; signed or accepted versions are never overwritten (an edit makes a new version); a truly impossible action warns with what to add.

### What changed
- **Migration 341:** `warning_ack`, one append-only row per acknowledged warning: the job, the warning's key, what it is about, a fingerprint of its values, the sentence shown, the values at that moment, who pressed Acknowledge and when. Row-level security by company; audited.
- **Server:** `server/warnings.ts`: `requireAcknowledged()` answers 409 `acknowledge_required` with the warnings until the request names their fingerprints, then records them in the same transaction and lets the action go ahead. `warningStates()` gives a read its warnings with "acknowledged by, at". Changed values give a new fingerprint, so the warning asks again.
- **History:** an acknowledgement shows in the job's history ("Warning acknowledged: …"; the sentence for the Owner or an Admin only).
- **Screens:** `app/kit/AcknowledgeWarnings.tsx` (the warning, an Acknowledge button, and "Acknowledged by {name}, {date}" once pressed) and `app/lib/acknowledge.ts` (read the 409, resend with the fingerprints). English and Spanish.
- **Export and purge:** the table is in the export and in the index-delete purge list.
- No gate is converted here; the legal gates follow in the lane's next PR, the rest in the gates 2 and gates 3 lanes.

### Checks
- `npm run typecheck` clean; `npm test` 373 files passed (6487 tests); `tests/integration/warning-ack.test.ts` 6 of 6; `t9-export-restore`, `a47-purge`, `table-guard`, `a28-overview`, `a15-job-scope` passed (local PostgreSQL 16 + PostGIS); `secrets:check`, `licenses:check`, `constants:check` clean.
