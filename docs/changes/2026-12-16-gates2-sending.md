## 2026-12-16: Gates 2, sending and the price book warn with Acknowledge for the Owner

Task record: [docs/tasks/gates2-documents-money.md](../tasks/gates2-documents-money.md) ("Sending customer documents" and "Price book and custom prices", PR 6). Branch `claude/gates2-sending`. Built on legal 1's shared block ([acknowledge.md](../spec/acknowledge.md), migrations 341 and 360).

Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"

Carson, 2026-12-16: "I want that for the entire rooftec app as well. Nothing for the owner should be blocked"

Carson, 2026-12-16, on the exceptions (sign-in security; signed or accepted versions never overwritten; a truly impossible action says what to add): "Keep the exceptions".

These quotes are the dated sign-off for every test below that asserted one of these refusals and now asserts the warning.

### What changed
- **Sending** (`server/deliveries.ts`, migration 355). Each rule warns, the Owner presses Acknowledge, and the send goes. Nothing is written by the refused call.
  - Version has a newer one: `delivery.superseded_version`. Queued rows are no longer suppressed as superseded at the pre-send check once acknowledged.
  - Another version of the project is accepted: `delivery.another_version_accepted`, at the queue, the draft review, the handoff and the in-person send. The version goes out as it is and stays approved (sending is never acceptance).
  - A money document, or a change order, on an agreement that is not executed (approved, cancelled or voided): `delivery.money_document_not_executed`, `delivery.change_order_not_executed`. The pre-send check does not suppress it for the agreement's state once acknowledged.
  - A reminder nobody reviewed: handoff warns `delivery.draft_not_reviewed`; Acknowledge reviews and hands off in one step. The Approve step still works as before.
  - Database (migration 355): `delivery_guard` and `delivery_recheck` are patched from `pg_get_functiondef` (each text found the stated number of times, or the migration fails). The trigger reads `warning_acknowledged()` (migration 360) for the version or the agreement.
- **Price book** (`server/pricebook.ts`): a second active product on a recipe line warns `pricebook.replace_active_product`. After Acknowledge the old product is deactivated (its prices stay on file) and the new one is added, or the retired one brought back, in one step. The press has no job (`project_id` null). A duplicate SKU on another product still refuses.
- **Screens.** A 409 `acknowledge_required` shows the warnings with Acknowledge (the shared block) and sends the same request again: the Quote send dialog (`Quote.tsx`), the Agreement send panel (`Send.tsx`) and its Approve and Hand off steps (`Agreement.tsx`, `save.ts`), the Payments send (`payments/save.ts`, `Payments.tsx`) and the closeout send panels (`SendPanels.tsx`).
- **Spec:** [acknowledge.md](../spec/acknowledge.md) lists the keys; [data-model.md](../spec/data-model.md) states the price-book rule as "warns with Acknowledge for the Owner".

### Review fixes (reviewer findings on this branch against origin/main)
1. **A stale press never lets a send through.** The press on an agreement stores the state it was given for (`values.agreementState`). Migration 355 adds `agreement_state_acknowledged(agreement, key, state)`; `delivery_guard` and `delivery_recheck` use it in place of `warning_acknowledged`, so a press given while the agreement was approved does not cover it once it is voided or cancelled (the database asks again). The route's pre-send check reads the same function. At the handoff the agreement's warning is asked again with the state it is in now (`server/deliveries.ts`, handoff and approve), so the Owner sees one Acknowledge, not a suppression.
2. **The unreviewed-draft step is generic.** Every purpose that starts as a draft (reminder, money document, change order, certificate, warranty) is reviewed by the same queue move, so the key is `delivery.draft_not_reviewed` (was `delivery.reminder_not_reviewed`), worded with the purpose. Nothing depends on the review of a non-reminder draft beyond that move, and Carson, 2026-12-16: "Nothing for the owner should be blocked".
3. **Price book.** `Pricebook.tsx` drops the Acknowledge press (`replaceAck`) when the sheet opens or closes and on any failure other than the acknowledge request, so a later Save never resends an old press.
4. **One press.** `requireAcknowledgedAcross` (`server/warnings.ts`) asks the delivery's, the agreement's and the version's warnings together: one 409 holds them all and one request records each on its own subject. The queue, review and handoff routes use it.
5. **Superseded after queueing.** The handoff and the review pass the real "has a newer version" fact, so a row whose version was superseded after queueing warns with Acknowledge at the handoff instead of being suppressed as `superseded`. Tests flipped: FX15-a2 (`t13-fx15-communications.test.ts`), c5 (`t15-closeout-documents-api.test.ts`) and the cancelled-agreement reminder (`t14-reminder.test.ts`: warns with the state "cancelled", then sent once acknowledged). The domain-level FX15-a2 recheck (`superseded`) is unchanged; Carson's 2026-12-16 quotes above are the dated sign-off.

New tests (`gates2-sending.test.ts`): A's press does not open B (version) and X's does not open Y (agreement); a retried send with the same key after Acknowledge makes one delivery; a version superseded after queueing warns at the handoff; a stale press for another agreement state is refused by the route and by `delivery_recheck`; the agreement and version warnings are one 409 and one press; legal 1's consent stop (`no_erecords_consent`) and opt-out suppression still apply to an acknowledged send.

### Stops kept
- A draft version: `version_closed`, now saying "Approve this version first." The document is made at approval, so there is nothing to send until then (exception 3).
- A certificate or warranty on an agreement that is not executed; legal 1's sending stops; `message_too_long`, `unsendable_text`, `no_document`, `unsafe_recipient`, `no_link_expiry`, `contract_version_moved`, `document_moved`, not a change version, change not a quote, state and outcome checks, role checks, duplicate SKU, no price to restore, fingerprint mismatch.

### Tests flipped (each asserted a refusal that is now a warning)
- `tests/integration/t13-fx15-communications.test.ts`: the in-person quote beside an accepted version (CG3), queueing another version's quote or agreement, handing off another version's SMS, and FX15-d1/d2 (a reminder's handoff before review). Raw-SQL refusals without the press are unchanged.
- `tests/integration/t13-review-dg1-f42.test.ts`: the draft-to-queued route (raw SQL still refuses).
- `tests/integration/t14-reminder.test.ts`: a payment reminder on a cancelled agreement.

New: `tests/integration/gates2-sending.test.ts`. For each converted stop it checks 409 `acknowledge_required` with nothing written, success with Acknowledge, the `warning_ack` row and the job's History line (the price book has none, `project_id` null), and the kept stops.

### Not done
- A queued row that needs a press only at a later step (for example, another version is accepted after the queue) shows the server's sentence on the Payments page's per-row Approve and Hand off buttons with no Acknowledge button yet; the Agreement page has it.
- The Quote page's per-row handoff after its send dialog has the same gap.
- The price-book product form has no screen change in this note: it shows the server's sentence.

### Pixels
No resting screen changed: the warnings draw only after a 409.

### Migration note
Migration 355 patches the live text of `delivery_guard` and `delivery_recheck`. A later migration that redefines either must start from the live definition, or it drops these exceptions; the gates2-sending tests would then fail.
