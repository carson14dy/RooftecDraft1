# Warnings that never stop an action

Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge." And: "I want that for the entire rooftec app as well. Nothing for the owner should be blocked."

A rule that used to refuse an action now says what the rule is and what is not met or not set. The person presses **Acknowledge** and the action goes through. The press is recorded with who and when, and shows in the job's History.

## The three exceptions

Carson, 2026-12-16: "Keep the exceptions."

1. **Sign-in security stays.** Passwords, sessions, the sign-in lock and the one-time tokens are not warnings.
2. **Signed and accepted versions are never overwritten.** An edit to one makes a new version (invariant 2). That is not a block on the person; it is how the record stays true.
3. **A truly impossible action warns with what to add.** When a step cannot be done (no signer, no price, nothing to send to), the answer says what to add. There is nothing to acknowledge.

## How a route uses it

Code: `server/warnings.ts`; shapes in `packages/domain/src/acknowledge.ts`.

1. Compute the warnings from the record: `Warning = { key, text, values }`. `key` is a short lowercase key (`agreement.send_without_notice`; letters, digits, `_`, and `.` between parts). `text` is the English sentence saying what the rule is and what is not met or not set. `values` are the facts at that moment.
2. Inside the route's transaction, before the write: `await requireAcknowledged(c, { table, id, projectId }, warnings, req.body)`. `projectId` is the job (or null); it is what puts the row in that job's History.
3. If every warning is acknowledged it returns the list (`WarningView[]`, all acknowledged) and the route writes. Echo the list in the answer if the screen should show it.

A warning is acknowledged once per fingerprint: `sha256(canonicalJson({ key, subject table and id, values }))`. The same facts are not asked twice, for anyone in the company. **Changed facts are a new fingerprint and ask again.** The sentence is not part of the fingerprint.

### The 409

When a warning is pending, `requireAcknowledged` throws and the route answers:

```
409 { "error": "acknowledge_required", "message": "<the first pending sentence>",
      "warnings": [ { "key", "text", "values", "fingerprint", "acknowledged": null | { "by": "<name>", "at": "<ISO time>" } } ] }
```

`warnings` holds every warning of the action, pending and acknowledged. Nothing is written by the refused call (the transaction rolls back).

### The client retry

`app/lib/acknowledge.ts`: `acknowledgeRequired(err)` returns the warnings of such an answer (or null). The page shows them with `app/kit/AcknowledgeWarnings.tsx`; the Acknowledge button calls `onAcknowledge(fingerprint)`, and the page sends the same request again with `withAcknowledged(body, fingerprints)`, which sets `body.acknowledge` to the fingerprints. An acknowledged warning stays on the screen as "Acknowledged by {name}, {time}". A fingerprint in `acknowledge` that matches no current warning is ignored (the screen was stale), so a warning whose facts changed asks again. A body whose `acknowledge` is not a list of strings is a 400.

### The record

Table `warning_ack` (migration 341): append-only, row-level security by company, audited. Any active member records their own press; `acknowledged_by` and `acknowledged_at` are set by the database, never by the caller. The job's History (`GET /projects/:id/history`) lists it as "Warning acknowledged" (Paperwork); the Owner or an Admin also reads the sentence: "Warning acknowledged: <text>". Other roles see the label without the sentence, because a sentence can name an amount.

A job that has a warning acknowledgement cannot be deleted for good ("other records"), like any record that points at it.

## Legal stops converted (legal 1, 2026-12-16)

| Key | Subject | Where it is asked | Values |
|---|---|---|---|
| `legal.rule_set_unknown` | the project | prepare and execute (preview shows it in `legalWarnings`, never refuses) | `reason` |
| `legal.spanish_wording_not_lawyer_approved` | the agreement | execute only; links, deliveries and executed-copy hand-offs on a Spanish paper stay refused | `salesLanguage`, `paperSpanish` |
| `legal.hold.windows_open` | the agreement | the Owner override of the order hold | the state and federal window ends as stored ("not set" when unknown) |
| `legal.hold.oral_notice_missing` | the agreement | the Owner override | `oralNoticeAt`, `executedAt` |
| `legal.hold.acknowledgment_missing` | the agreement | the Owner override | `signersWithoutAcknowledgment` |

The agreement read (`GET /projects/:id/agreement`) returns `warnings` for those that apply now, acknowledged ones included. Kept as they are, with the reason: `required_fields` at prepare (S49: the notice must print the seller's name, address and phone, so it says what to add), `time_zone_mismatch` (a clock in another zone needs clock work), `rule_set_changed` and `rules_pack_changed` (frozen agreements: void and prepare again), the consent and send stops (nothing sends that did not before), and the plain computed-time release (it points to the override). The full inventory of legal stops is in `docs/tasks/legal1-warn-dont-block.md`.

## Trigger twins (gates 3, migration 360)

Some converted rules are also enforced by a database trigger. `warning_acknowledged(subject_table, subject_id, key)` (migration 360) is true when a `warning_ack` row of this company exists for that subject and key. The route records the press with `requireAcknowledged` before its write, in the same transaction, so a trigger that repeats the rule lets the write through when this returns true. The trigger reads only the key and the subject, not the fingerprint: the route asks again when the facts change. Carson, 2026-12-16: "Nothing for the owner should be blocked".

## Quotes (gates 2, migrations 350 and 356)

| Key | Subject | Where it is asked | Values |
|---|---|---|---|
| `quote.approve_total_unknown` | the version | approve | `versionNumber`, `reasons` |
| `quote.approve_superseded` | the version | approve (a version with a newer one) | `versionNumber` |
| `quote.option_limit`, `quote.version_limit` | the project, the option | a new option past 20, a new version past 100 | `limit`, `position` or `versionNumber` |
| `quote.signed_copy_closed_version` | the version | signed-copy upload (header `x-rooftec-acknowledge`) | `versionNumber` |
| `quote.accept_validity_unknown` | the version | accept, for a quote version and a change order, while CLK-10 is unset | `versionNumber` |
| `quote.prepare_on_accepted` | the project | prepare on an accepted version whose agreement is executed: prepared as a change order on it | `acceptedVersionNumber` |

Kept as stops (exceptions 2 and 3): an accepted version is never overwritten; prepare on an accepted version with no executed agreement ("execute its agreement, then changes come as a change order"); approving or accepting a second version while one is accepted (CG3: "start a change order on the accepted version"); a signed copy on an accepted, withdrawn or document-less version; a contract total that is unknown where arithmetic needs it.
