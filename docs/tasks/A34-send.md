# Task record: A34 send controls (server)

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The server half of A34's "Send by email" and "Send by text" on an invoice, a receipt and a credit memo, now that A38a added the money-paper link kinds. No screen: A34d places the controls. Brief: `docs/briefs/a34-send-controls.md` |
| Approved | Tier L under the standing approval (2026-11-06) and `docs/briefs/a34-send-controls.md` (2026-12-10) |
| Level of done | Local task |
| Branch | `claude/a34-send-controls` |
| Migration number | None |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | Not measured |
| Exit lines | The plan A34 test line for send controls ("builds the right address or number and the document's link, records the hand-over, sends nothing by itself and is absent for a customer marked do-not-contact"): passed for the server half (database tests above); the screen half is A34d. Other rev 17 exit lines: not run |

## What this task does

- The payments read offers Send by email and Send by text on an invoice, a receipt and a credit memo only to the Owner or an Admin, and only with consent, no stop, no opt-out, no do-not-contact, not a Spanish sale and not a settled invoice.
- A send records the hand-over with the paper's link and opens the sender's own app; nothing is sent by the app.
- `packages/domain/src/handoff-address.ts`: the one builder of the sms: and mailto: links, and the allow-list of safe recipients. An unsafe address gets no send control, and its hand-over is refused 409 `unsafe_recipient` before any link exists, for every purpose.

## Checks (local, 2026-12-12)

- `npm run typecheck`: clean.
- `npx vitest run packages/domain/test/handoff-address.test.ts`: 1 file, 32 tests passed.
- Database tests (`a34a-payments-rules`, `a38a*`, `t13-public-link`, `t13-fx15-communications`): 4 files, 76 tests passed.
- `npm test`: 258 files passed, 1 skipped; 4,776 tests passed, 5 skipped, 1 todo.
- `npm run secrets:check`: 2,296 files checked, no credentials found.
- `npm run words:check`: ok.
- Database tests named in the brief, before the review fixes (main merged): `a34a-payments-rules`, `a38a*`, `t14*`, `t13-public-link`, `a15-sweeps`: 38 files, 303 tests passed. After the fixes, the round-3 reviewer ran `t14-ledger-api`, `t14-permissions`, `t14-delivery-sql` and `a15-sweeps`: 4 files, 57 tests passed.
- The whole database suite (`npm run test:integration`) on b552027, after the address rule began to guard every electronic hand-over: 175 files, 2,407 tests passed.
- Local database: PostgreSQL 16 with PostGIS 3.4; CI runs PostgreSQL 18. The Node 24 run is main-only (CI).

## Review rounds

- Round 1: two should-fix findings, an unsafe mailto recipient and no email hand-over test. Fixed in 2eb9253.
- Round 2: one should-fix finding, the apostrophe in the local part and the agreement-wide scope of the address rule. Fixed in 2bc80ca, with a nit on counting `signed_link` rows in the refusal test.
- Round 3 (whole diff): pass; nits only (this record's test list, completed here; the 409 sentence "queue the send again" where a new delivery is needed; the allow-list refuses some rare valid characters, failing closed, so such a customer is handed the paper in person).

## Open for Carson

- The 8 a.m. to 9 p.m. texting hours (D11) have no signed constant, so Send by text checks no hour. Carson signs the hours as a constant; the line is in `docs/plan/open-items.md`.
- Internationalised (non-ASCII) email domains are refused for hand-over until a later task converts them.
