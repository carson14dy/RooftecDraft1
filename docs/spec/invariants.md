# Invariants

Approved by Carson DeYoung on 2026-11-06 (drafted in session 1).

- **Sources:** plan §17, "Invariants every build task must test" (invariants 7–10 come from CG19).
- **Exit lines served:** B1.2, B1.3, B1.5, C.1, C.3, C.4, F.1, F.3, F.4.

Every build task tests the invariants its work touches. Each invariant below lists the test that proves it, the first task that must enforce it, and the fixtures that exercise it. CG19 asks for one CI test per invariant from 7 to 10.

## 1. Scope
- **Rule:** no query, blob, job, export or signed URL crosses `company_id`.
- **Proof:** negative tests on the actual API, blob and export paths, with row-level security as the second layer (A8). CI fails any table that lacks `company_id` or RLS (T4).
- **First enforced:** T4, T5. **Fixtures:** FX02.

## 2. Immutability
- **Rule:** an accepted EstimateVersion or an executed Document cannot change. A change creates a new version with provenance.
- **Proof:** an UPDATE on an accepted version fails even in SQL (T12).
- **First enforced:** T12 (database trigger per the repository layout). **Fixtures:** FX07.
- **Dated rule (Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"; "Keep the exceptions").** An accepted version is still never overwritten: an edit to it is a new version, and once its agreement is executed that new version is a change order on it, made in one step. Preparing a quote on an accepted version warns with Acknowledge for the Owner (`quote.prepare_on_accepted`) and prepares the same pricing as a change order; with no executed agreement there is nothing to amend, so the answer says "execute its agreement, then changes come as a change order". CG3 (one accepted version per project) stays: approving or accepting a second version while one is accepted still stops, and its sentence says to start a change order on the accepted version. Accepting a version whose valid-until is unknown (CLK-10 unset) warns with Acknowledge for the Owner (`quote.accept_validity_unknown`); it is accepted with the valid-until left "not set", never a made-up day ([acknowledge.md](acknowledge.md)).
- **Dated note (A14, 2026-11-30; plan 1.4b).** 2026-11-16, Carson: "any quote or estimate needs to be approved by owner, admin, or project manager before salesman can give them that estimate or / proposal." The Owner, an Admin or a Project manager approves every quote version before it is shown, handed or sent to a customer. The Owner or an Admin approves every change-order version before it is sent. Sales may hand an approved quote or agreement to the customer from their own phone. Accepted versions and executed documents stay as they are; a change makes a new version. Nothing here changes the rule: an accepted version never changes. Only who approves a quote version is wider; who approves a change-order version is not.

## 3. Labels by type (R8)
- **Rule:**
  - measured and inferred values are different types in `packages/domain`;
  - a customer document's view model accepts only measured or entered values, so an inferred pitch cannot compile into a customer PDF.
- **Proof:**
  - a type-level test, plus a quote built with an inferred pitch that prints none of it (R8);
  - an illustrative value cannot fill a measured field (FX14).
- **First enforced:** T3 (types), T12 (customer PDF). **Fixtures:** FX14. **Related:** N18-21.

## 4. Idempotency
- **Rule:** creates and outbound sends carry keys. Duplicate or out-of-order events never double-send or double-advance.
- **Proof:**
  - a double tap, retry or second tab makes exactly one Project (T7);
  - a replayed event creates no second row or message (T14).
- **First enforced:** T7, then T13 and T14. **Fixtures:** FX01, FX09, FX15.

## 5. Append-only
- **Rule:** payments, audit events and inbound events are never updated in place.
- **Proof:** an update or delete on those tables fails, and corrections arrive as new rows (A7).
- **First enforced:** T4 (audit), T14 (payments). **Fixtures:** FX09, FX10.

## 6. Unknown is not zero
- **Rule:** a missing cost, pitch or price stays unknown through every calculation.
- **Proof:**
  - an unknown section leaves the total incomplete (FX04);
  - a missing cost shows "floor not checked" (FX05);
  - an unknown price never becomes $0 (FX08).
- **Never a stop for the Owner (Carson, 2026-12-16):** "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge" and "I want that for the entire rooftec app as well. Nothing for the owner should be blocked". An unknown value warns with Acknowledge for the Owner and the action goes on; the value stays unknown and a customer document prints "not set" in its place (approving a quote with an unknown total: `quote.approve_total_unknown`, FX06). Arithmetic that needs the value (an installment schedule or a change order on an unknown contract total) still stops and says to set the total first, because nothing may be made up ([acknowledge.md](acknowledge.md), exception 3).
- **First enforced:** T3. **Fixtures:** FX04, FX05, FX08.

## 7. Expected revision (CG19)
- **Rule:** every mutation of an editable record carries the revision it read. A stale edit returns a conflict and never overwrites accepted scope or money.
- **Proof:** an edit made against an old revision returns a conflict (FX07).
- **First enforced:** T4. **Fixtures:** FX07.

## 8. Tenant context (CG19)
- **Rule:**
  - the company comes from the session's membership, never from a request parameter;
  - each transaction sets the tenant with a transaction-local setting, so a pooled connection never carries the previous request's company;
  - foreign keys include `company_id`, and internal IDs are opaque;
  - the role comes from membership. An Owner's view-as flag on the server session may narrow it for reads. It never widens it and never writes. (Carson, 2026-11-16: "Let's keep it as read-only preview checked by the server for now.")
- **Proof:**
  - a spoofed `company_id` and a cross-company foreign key are rejected;
  - a pooled connection never carries the previous company (FX02);
  - the view-as flag lives only on the server's session record, a read as another person equals that person's own read, and a change while viewing as is refused (A16b).
- **First enforced:** T4. **Fixtures:** FX02.

## 9. Outbox and inbound identity (CG19)
- **Rule, outbound:**
  - a business change and its outbox row commit in one transaction;
  - an outbound send carries the recipient, the approval and the exact version, and is rechecked before it leaves;
  - an uncertain result is reconciled, never blindly re-sent.
- **Rule, inbound:** an inbound event is keyed by company, provider and event ID, plus a payload hash. The same hash is a no-op; a different hash goes to reconciliation.
- **Proof:**
  - approval revoked after queueing suppresses the send (FX15);
  - a duplicate webhook adds nothing (FX09).
- **First enforced:** T13, T14. **Fixtures:** FX09, FX15.

## 10. Evidence modes (CG19)
- **Rule:**
  - every evidence row carries its mode (simulated, manual or live), and only manual or live evidence satisfies a gate;
  - a stage status never creates evidence.
- **Proof:**
  - a simulated signature never executes an Agreement (CG4);
  - a simulated message cannot satisfy a real gate (FX15);
  - moving a card to Production leaves readiness unsigned (CG1).
- **First enforced:** T4 (source and evidence tables carry capability modes), then T13. **Fixtures:** FX15.
