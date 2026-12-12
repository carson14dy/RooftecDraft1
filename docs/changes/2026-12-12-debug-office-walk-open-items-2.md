## 2026-12-12: Debug lane, office job screens: open items from the normal-path walk

- **Scope:** a follow-up to `2026-12-12-debug-office-walk-open-items.md`, whose "Not walked" section this note closes. The lane walked the normal quote path through the office UI on a local production build with synthetic jobs:
  - the Owner prepared, approved (with a typed valid-until date), handed over in person and recorded acceptance;
  - the Project manager prepared and approved;
  - Sales prepared, and the Owner approved.
- **Results:** every save persisted after a reload. No page error, and no write answered 400 or above.
- **Fixed in PR 178:** the Overview job file's "accepted 2026-12-12" now reads as the page writes days.

### For Carson to rule on

1. **Sales and the Project manager have no hand-over control in the office.** After approval, the Quote page draws no hand-over for either role and gives no reason. The quote read answers `can.send: false`, and the page draws the hand-over controls for the Owner only (`app/pages/project/quote/bag.ts:406`). Yet `docs/spec/permissions.md:94` says Sales and a Project manager hand over an approved quote, and `POST /api/deliveries` accepts `delivery.handover` for both roles (`server/deliveries.ts:560-565`, `server/authorize.ts:91`). Dated line 4 says Sales hand over "from their own phone", so this may be meant for the sales phone (A40, not built). Should the office Quote page offer it now?

### Smaller gaps

- **The send sheet:**
  - "Send by email" and "Send by text" open the same sheet, with "Text from my phone" chosen.
  - An in-person hand-over is reached only through that sheet's dropdown, under a "Queue for sending" button.
  - After one, the row reads "In person · sent" and then "Nothing is sent by the app. Send it, then mark it sent from the Sent history.", but in person has no such step.
- **The preparer's own version:** the preparer sees "Sent for approval" with "Return to <their own name>…".
- **Sales on an unapprovable version:** Sales see "Ready to approve" on a version they cannot approve.
- **The stored document page:** offers "Send by email" and "Send by text" on a quote that is already accepted. Both answer "This sheet is not built yet. Nothing was changed."
- **The changed-prices line:** the Quote page prints "$1250.00" with no thousands separator (`packages/domain/src/quote-changes.ts` `money`). It is domain code that may reach a stored record, so it is left for a reviewed change.

### Checks

Docs only; no code changed.
