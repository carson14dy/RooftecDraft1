# Brief: Owner finish, the Closeout tab sends the certificate and the warranty

Project: Rooftec
Tier guess: L (sending rules)
Skill stack: Feature build

## Goal
The Owner or an Admin sends a stored completion certificate or warranty from the Closeout tab, by email or by text, through the delivery engine (`POST /api/deliveries`, approve, hand-off, outcome) at $0. The app opens nothing and sends nothing itself: the hand-off's `mailto:` or `sms:` link is shown for the person to open in their own app, then they mark it sent or failed.

## Why
Carson, 2026-12-14: finish blocked features with the recommended choice; he may change it later. Change orders stay unsent (practice copy until counsel answers, Q47).

## Scope
- In: `app/pages/project/closeout/` (bag, data, send, SendPanels), the Document page's send routing (`app/pages/document/bag.ts`), the shared `app/pages/project/payments/save.ts` and `data.ts` (closeout document on a send and a hand-over row), twelve words in English and Spanish.
- Out: any server or migration change, other roles, the generated board files, change-order send.
- Rules: Owner or Admin only; not while viewing as another person (no send button, no send panel, no hand-over panel); a stored current paper and an executed agreement with someone offered.

## Checks
- `npm run typecheck`; `npm run words:check`; `npx vitest run tests/unit/a37-closeout-send.test.ts tests/unit/a37-closeout-bag.test.ts tests/unit/a32-document-bag.test.ts`.
- Change note: `docs/changes/2026-12-14-owner-finish-closeout-send.md`.
