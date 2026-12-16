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

## Sending and the price book converted (gates 2, migration 355)

Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"; "I want that for the entire rooftec app as well. Nothing for the owner should be blocked"; "Keep the exceptions". Each rule below warns with Acknowledge for the Owner and no longer refuses.

| Key | Subject | Where it is asked | Values |
|---|---|---|---|
| `delivery.superseded_version` | the version | queueing a quote, agreement, reminder, notice, change order, certificate or warranty; the pre-send check does not suppress it as superseded once acknowledged | `versionNumber` |
| `delivery.another_version_accepted` | the version | queueing, reviewing a draft, handing off and sending in person (the database repeats the rule and reads the press) | `versionNumber` |
| `delivery.money_document_not_executed` | the agreement | queueing, reviewing or handing off an invoice, receipt, payment reminder or credit memo; the press holds for the agreement's state when it was given (the database reads `agreementState`), so a press while it was approved asks again once it is voided or cancelled | `agreementState` |
| `delivery.change_order_not_executed` | the agreement | queueing, reviewing or handing off a change order; held to the state as above | `agreementState` |
| `delivery.draft_not_reviewed` | the delivery | handing off a draft nobody reviewed (a reminder, money document, change order, certificate or warranty): the Owner reviews and hands off in one step | `purpose` |
| `pricebook.replace_active_product` | the product replaced (no job) | adding a product, or bringing a retired one back, on a recipe line that has an active product: it is deactivated (its prices stay on file) and the new one takes its place | `recipeLine`, `replacedName`, `replacedSku` |

A send that has an agreement warning and a version warning asks them together: one 409 holds both, one press records both (`requireAcknowledgedAcross`). A version that goes out beside a newer or an accepted one stays approved: sending is never acceptance, and it is not issued over them. The same facts are asked once: one press on the version serves the queue, the review and the handoff.

Kept as they are, with the reason: a draft version is not sent (`version_closed`: its document is made at approval, so the answer says "approve this version first"); a certificate or warranty on an agreement that is not executed, and the legal sending stops of legal 1; `message_too_long`, `unsendable_text`, `no_document`, `unsafe_recipient`, `no_link_expiry`, `contract_version_moved`, `document_moved`, not a change version, state and outcome checks, role checks, a duplicate SKU, no price to restore and a fingerprint that does not match.
