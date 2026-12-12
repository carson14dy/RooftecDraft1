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
| Exit lines | Not run beyond the named tests |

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

## Review rounds

- Round 1: two should-fix findings, an unsafe mailto recipient and no email hand-over test. Fixed in 2eb9253.
- Round 2: one should-fix finding, the apostrophe in the local part and the agreement-wide scope of the address rule. Fixed in this round, with a nit on counting `signed_link` rows in the refusal test.

## Open for Carson

- The 8 a.m. to 9 p.m. texting hours (D11) have no signed constant, so Send by text checks no hour. Carson signs the hours as a constant; the line is in `docs/plan/open-items.md`.
- Internationalised (non-ASCII) email domains are refused for hand-over until a later task converts them.
