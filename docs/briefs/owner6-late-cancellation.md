# Brief: owner6, a late cancellation notice becomes a request the Owner decides (Carson's answer 2 of 2026-12-15)

Project: Rooftec
Tier guess: L (cancellation rights, schema, money)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
A customer's written cancellation sent after every cancellation window that can be shown to have ended is no longer recorded as a cancellation. It is recorded as a "late cancellation request"; the agreement stays executed; the Owner then releases the customer (the agreement is cancelled, with any documented costs he keeps recorded) or holds to the contract. Everything stays in history. A notice sent inside a window, or one whose lateness cannot be proven, is a cancellation exactly as today.

## Why
Carson, 2026-12-15, to "Does a cancellation notice the customer sends after both cancellation windows still count as a cancellation?": "research what other companies would do". Coordinator research (FTC Cooling-Off Rule, 16 CFR 429; SDCL 37-24-51): a notice mailed or sent inside the window counts even if it arrives later (the sent or postmark date controls); one sent after the windows is not a legal cancellation, and contractors treat it as a request to cancel: they hold the customer to the contract or agree to release them, often keeping documented costs under the contract's own terms; if the notice of the right to cancel was never properly given, the window never started and the cancellation counts. LAWYER: counsel confirms.

SDCL 37-24-51 (title confirmed on the official table of contents, sdlegislature.gov, 2026-12-15; the body was read only as a summary): the storm-contract right runs 72 hours from signing **or** 72 hours from the customer being told the insurer denied the claim in whole or in part. The app stores no insurer-denial record (CLK-3's second trigger has no clock), so on a job whose storm notice is required that window can never be shown to have ended.

## Scope
- In:
  - Pure classification in `packages/domain` beside `cancellationTimeliness` (`packages/domain/src/clocks.ts:233`).
  - `POST /api/agreements/:id/cancellation` (`server/agreements.ts:1664`): classify under the agreement lock from the stored `deadline_clock` rows; a cancellation goes on exactly as today; a late one is stored as a request and the agreement stays `executed`.
  - Migration 230 (block 230–239): append-only request and decision tables.
  - A decision route (release or hold), the agreement read exposing requests and decisions, the Agreement page showing them with the two actions (Owner), English and Spanish words.
- Out: any clock value, CLK constant, notice wording, template, stored document or golden fixture; the `agreement_state` enum (no new state); backfilling already-cancelled rows; the refund maths (`refundObligation`).

## Rules (decided at the plan gate)
1. **Late only when proven.** A notice is a late request only when ALL hold: not a mailed notice with an unreadable postmark; the sent time is stated; the `sd_signing` and `ftc` clock rows both exist with a known end (`due_at` not null) and the sent time is after both; and either the storm notice is not required for the job (`noticesRequired`: both stored answers "no") or the request carries the Owner's statement `insurerDenial: "none_within_72_hours"` (no insurer denial was given to the customer in the 72 hours before the sent time). Anything else (an unknown window, a missing clock row, an unreadable postmark, a storm or insurance job without that statement, `insurerDenial: "denied_within_72_hours"`) is a cancellation exactly as today.
2. **No new agreement state.** A pending or held request leaves the agreement `executed`; order holds, ledger refunds, deliveries, dashboard and the CPA export keep reading `cancelled` as final.
3. **Release** moves the agreement to `cancelled` through the same writes the cancellation route makes today (the request's sent time, received time, method, postmark, note and file; the CLK-8 refund clock from the received time, so the existing guards and `refundObligation` hold unchanged). The decision row records `costs_kept_cents` (bigint, null = not stated, never 0 by default; ≥ 0) and a note. The money the Owner keeps is a record only: the refund owed stays as `refundObligation` computes it (unknown, pending counsel), and the card says so.
4. **Hold** records the decision; the agreement stays executed. A held request may later be released (a second decision row); a released request takes no further decision; a request on an agreement no longer executed takes none.
5. **History:** both tables append-only (no update, delete or truncate), RLS by company, `audit_row`, on the `db/migrations/053_price_import.sql` pattern; a new request while one is pending is refused (409).
6. **Permissions:** `agreement.manage` for both routes (Owner/Admin), as the cancellation route today.

## Context pointers
- `server/agreements.ts:1664-1709` (route), `:755-790` (timeliness and the cancellation view), `:689` (`noticesRequired`), `viewOf`.
- `packages/domain/src/clocks.ts:220-239`, `packages/domain/src/agreement-gate.ts` (`noticesRequired`).
- `db/migrations/013_agreements.sql:289-333`, `:925-947`, `:1034-1133`; `db/migrations/110_agreement_rules.sql:216-225`; `db/migrations/053_price_import.sql:8-51`.
- `app/pages/project/agreement/Agreement.tsx:300-330` (hand-written panels go after `Page(v)`, as `SendPanel`), `executed.ts:177-240` (the generated cancellation card keys), `save.ts:254-279`, `words.ts`.
- Tests: `tests/integration/t13-agreement-api.test.ts:274-389`, `tests/integration/agreement-helpers.ts` (`backdateExecution`, `execute`), `tests/integration/t15-schema.test.ts:13-20`.

## Constraints
- No pixel reference changes; the generated page (`app/ui/generated/`) is not edited.
- No golden fixture value changes; add tests.
- Money in exact cents (bigint); unknown stays unknown.

## Acceptance checks
- [ ] Domain unit tests: every rule-1 case, including the storm-job and unknown-window cases staying a cancellation.
- [ ] Integration (CI): an in-window notice cancels as today; a late notice on a no-storm, no-insurance job returns the request, the agreement stays executed with no refund clock; hold keeps it executed; release cancels it with the refund clock and records the kept costs; a storm-unknown job's late notice cancels as today; the tables refuse update and delete; another company cannot read them; a second pending request is refused.
- [ ] `npm run typecheck`, `npm test`, `npm run secrets:check`, `npm run licenses:check`, `npm run constants:check` pass; CI green.
- [ ] On the Agreement page the Owner sees "Late cancellation request" with its sent and received times, Release (costs kept, note) and Hold, and the decisions in order.

## Open questions
- For counsel: the whole late-request rule; whether a release must follow the statutory refund day; the insurer-denial statement as the only way a storm job's late notice becomes a request.
