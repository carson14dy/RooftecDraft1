## 2026-12-16: Gates 2, quotes follow-up (accept with unknown validity, one-step change order, screens)

Task record: [docs/tasks/gates2-documents-money.md](../tasks/gates2-documents-money.md) ("PR 3b, quotes follow-up"). Branch `claude/gates2-quotes-followup`. Follows [2026-12-16-gates2-quotes.md](2026-12-16-gates2-quotes.md); shared block in [acknowledge.md](../spec/acknowledge.md).

Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"

Carson, 2026-12-16: "I want that for the entire rooftec app as well. Nothing for the owner should be blocked"

Carson, 2026-12-16, on the exceptions (sign-in security; signed or accepted versions never overwritten; a truly impossible action says what to add): "Keep the exceptions".

These quotes are the dated sign-off for every test below that asserted one of these refusals and now asserts the warning.

### What changed
- **Accept with an unknown valid-until (CLK-10 unset):** warning `quote.accept_validity_unknown` on `POST /quote-versions/:id/accept`, for a quote version and for a change order (`server/quotes.ts`, `server/change-orders.ts`).
  - After Acknowledge the version is accepted with `valid_until` null. Nothing is made up: every document and page says "not set".
  - An expired price (a known date that has passed) still stops.
  - Downstream readers were checked and need no change: the agreement (create, sign, execute), the paperwork list, the payments, overview, history and agreement reads, and the quote page all handle a null valid-until. The gates2-quotes-followup test walks an accepted unknown-validity version to an executed agreement and reads each page: all 200, no 500.
- **One-step change order instead of a refusal** (`server/quotes.ts`, prepare route):
  - Prepare on a project that has an accepted version, with the agreement executed: warning `quote.prepare_on_accepted`. After Acknowledge the same pricing is prepared as a change order on the accepted version (kind "scope", reason "Prepared as a change order because version N is accepted.", no lines), through the existing change-order path. The accepted version's snapshot, document hash, total and state are unchanged (tested).
  - Prepare on an accepted version with no executed agreement: still a stop (nothing to amend), now saying "This version is accepted: execute its agreement, then changes come as a change order."
  - A change order must go on the accepted version's own option: another option answers `change_needs_accepted_root` before any warning is asked. An unknown contract total answers `contract_total_unknown` ("set the total first") before any warning.
  - Approving or accepting a different version while one is accepted (CG3, one accepted version per project) stays a stop, and its sentence now says what to do: "start a change order on the accepted version" (`ANOTHER_ACCEPTED_MESSAGE`, `server/change-orders.ts`).
- **Database (migration 356):** `estimate_version_guard` no longer raises `validity_unknown` when `quote.accept_validity_unknown` is recorded for the version in `warning_ack`; the `accepted_fields` check no longer requires `valid_until`. The function text is patched from `pg_get_functiondef` and fails loudly unless the refusal is found exactly once. A later migration that redefines `estimate_version_guard` must start from the live definition, or it drops this exception.
- **Screens** (`app/pages/project/quote/Quote.tsx`, `data.ts`, `bag.ts`): the shared Acknowledge dialog now serves four requests, each sent again with the same idempotency key plus the fingerprints:
  - Approve, including a superseded draft (Approve was hidden there; it is offered now, with "Approving it asks you to acknowledge that");
  - Prepare, for the version limit and for prepare on an accepted version;
  - Record acceptance, with no valid-until date (the button was off; it is on, and the page says it asks for an Acknowledge);
  - the signed-copy upload (fingerprints in header `x-rooftec-acknowledge`).
  - The option limit has no screen (the pilot UI shows option 1 only); the server asks, as before.
- **Spec:** dated "warns with Acknowledge for the Owner" lines in [invariants.md](../spec/invariants.md) section 2, [c-asphalt.md](../spec/c-asphalt.md) and the quote table in [acknowledge.md](../spec/acknowledge.md). `constants.md` and its CLK-10 row are untouched (the value is unchanged; only what happens when it is unset changed).

### Kept stops (and why)
- An accepted version is never overwritten (exception 2): a change is a change order.
- No executed agreement yet: nothing to amend, the answer says to execute it (exception 3).
- A second version approved or accepted while one is accepted (CG3).
- A change order on another option, an unknown contract total, an expired price, a signed copy on an accepted version.
- Not in this task, still stops (open for the next lane): executing an agreement whose version is approved with no valid-until (`validity_unknown` at execute, `packages/domain/src/agreement.ts`); a version that is superseded cannot be accepted.

### Tests flipped (each asserted a refusal that is now a warning or a clearer sentence)
- `tests/integration/t12-quote-api.test.ts`: acceptance while CLK-10 is unset (now warns, then accepts); the accepted-project message.
- `tests/integration/t15-change-order-api.test.ts`: a plain version on an accepted project (now warns, then a change order); a change with no price-hold days (now warns, then accepts).
- `tests/e2e/t12-quote.spec.ts` (FX06) and `tests/e2e/t12-review.spec.ts` (F40): the screen now shows the Acknowledge and the press accepts.
- `tests/unit/a31a-quote-bag.test.ts`: new cases for the superseded Approve, the acceptance button and the three request bodies.

New: `tests/integration/gates2-quotes-followup.test.ts`: without Acknowledge a 409 naming the rule and nothing written; with it the action succeeds; the `warning_ack` row and History line; the accepted version identical afterwards.

### Pixels
Resting pages are unchanged except where a version has no valid-until date (approved, current): the hold banner and the line under "Record acceptance…" read differently and the button is on; and a superseded draft shows Approve and a new supersede line. The pixel gate and canvas checks decide whether any reference needs re-making.

### Migration note
Migration 356 (numbers 356 to 359 were set aside for this lane; 357 to 359 are unused).

### Review
- Reviewer: pass.
- Fixed: a retry of a prepare made before a version was accepted now gets the version it made. The key is looked up ahead of the accepted-version check (`server/quotes.ts`, tested).
- Open, for legal 1, which owns agreement execution: executing an agreement on an approved version whose valid-until is unset still stops with "nothing can execute yet" (`server/agreements.ts`, `executeCheck`). The way past it is to record acceptance with Acknowledge first, and the message does not say so yet.
