# Brief: Owner reach, Pricebook Retire and the Document's Send

Project: Rooftec
Tier guess: M (Document send touches sending rules: treat the send part with tier L care)
Skill stack: Feature build

## Goal
Carson can retire a product on the Pricebook, and the Send by email / Send by text buttons on a stored document send it through the app's existing delivery engine (his own mail or text app opens with the document's link, and the send is recorded), instead of saying "not built yet".

## Why
Carson, 2026-12-14: the Owner can access and do everything; finish blocked features with the recommended choice so he can use them and change them later. No paid service: the delivery engine already sends at $0 by handing a composed message to Carson's own phone or mailbox (`db/migrations/014_deliveries_links_quote_guard.sql:1-22`).

## Scope
- In, Pricebook Retire:
  - `app/pages/pricebook/bag.ts:101-102` and `app/pages/pricebook/tabs.ts:43,55` (`pgHRetire`, today `i.act.held`): Retire calls the existing `PATCH /api/pricebook/products/:id` with `{ active: false, revision }` (`server/pricebook.ts:408-423`), then reloads the list; the server's refusal sentence shows in the page's toast as the other Pricebook writes do. Restore already exists (`POST …/restore`, `server/pricebook.ts:497`); if the page draws a Restore for a retired product, make sure it works too. Follow how the page's other writes are wired (find the Pricebook writes module and its toast).
- In, Document Send (`app/pages/document/bag.ts:12,24`, `app/pages/document/Document.tsx:49`, today a "This sheet is not built yet" toast):
  - **Never bypass the delivery engine.** Every send goes through `server/deliveries.ts`: `POST /api/deliveries` (queue), `POST /api/deliveries/:id/handoff` (pre-send recheck, consent, opt-out, link expiry; returns the `mailto:`/`sms:` `uri` with a signed link), `POST /api/deliveries/:id/outcome` (Carson confirms sent or failed). No raw `mailto:` built on the client, no new server route, no new link type.
  - Recommended (choice made for Carson): Send on the Document page takes Carson to the send sheet that already sends that kind of document, on its own job tab, opened if the tab can open it from the address: quote → the Quote tab's send; agreement and change order → the Agreement tab's send; invoice, receipt, credit memo → the Payments tab's send controls. Map these from the live code (`app/pages/project/quote/`, `app/pages/project/agreement/save.ts` and `data.ts`, `app/pages/project/payments/save.ts` and `data.ts`), and use the delivery purposes the server accepts (`server/deliveries.ts:563`).
  - Completion certificate and warranty: the engine accepts them (`purpose` `completion_certificate`, `warranty`, with `closeoutDocumentId`). If the Closeout tab has no send for them, build a small send sheet on the Document page that uses the engine exactly as the Payments tab's send does (same recipient choice: a project contact and one of its contact points and channel; queue, handoff, open the returned `uri`, then a sent / failed confirmation). If that is more than a small sheet, leave them held with a sentence that says where they are sent from today, and list it.
  - A standalone cancellation notice or any kind the engine has no purpose for stays held; its press says so in a true sentence (not "not built yet"), and it is listed.
  - Keep `sendDrawn` (who sees the buttons) as it is.
- Out: any server or migration change, other roles' views, the generated board files (never hand-edit), the Lead page, Settings.

## Context pointers
- `app/pages/pricebook/` (bag.ts, tabs.ts, Pricebook.tsx and its writes), `server/pricebook.ts:400-510`
- `app/pages/document/` (bag.ts, Document.tsx, data.ts, words.ts), `docs/briefs/a32-document-screen.md` (decision 9: Send held), `docs/briefs/a34-send-controls.md`
- `server/deliveries.ts:520-830`, `docs/spec/permissions.md:94`, `docs/spec/c-asphalt.md:105-115`, `docs/spec/invariants.md:70`, `docs/spec/data-model.md:184`
- Tests: `tests/e2e/a32-document.spec.ts:100-101` (asserts the held toast: update to the new truth), `tests/e2e/a43b-suppliers.spec.ts`, `tests/unit/a32-*.test.ts`, pricebook unit tests (`grep -rln "pgHRetire\|not built yet" tests`).

## Constraints
- No new dependency, no migration, no server change. Pixel references stay at 0 different pixels: buttons already drawn keep their look; only what a press does changes. A new sheet draws only when opened.
- Hard limits: legal clocks, cancellation rights, the agreement gate and invariants stay exactly as they are. Only approved, current versions are sent (the engine enforces it: show its refusal sentence, do not pre-empt it with a weaker check).
- New fixed text: English and Spanish rows in the page's words file.

## Acceptance checks
- [ ] `npm run typecheck` exits 0
- [ ] `npm test` exits 0
- [ ] `npm run port:check` exits 0
- [ ] `grep -rn "not built yet" app/pages/pricebook app/pages/document` finds no held Retire or Send (a kind still held says why in a true sentence)
- [ ] Unit tests: Retire's press sends `{ active: false, revision }` to the product's PATCH; the Document bag maps each sendable kind to its tab address (or sheet); a held kind's sentence
- [ ] e2e specs updated, not skipped

## Open questions
- None; Carson's standing rule: pick the recommended option and note it.
