## 2026-12-14: The Closeout tab sends the completion certificate and the warranty

Branch `claude/owner-finish-closeout-send`.
Brief: [docs/briefs/owner-finish-closeout-send.md](../briefs/owner-finish-closeout-send.md).

### Scope
- Closeout tab (`app/pages/project/closeout/`): "Send by email" and "Send by text" on a stored, current completion certificate or warranty, for the Owner or an Admin (role `owner_admin`, and not while viewing as another person), when the job's agreement is executed and someone is offered (an owner or signer contact with the customer's consent and the e-records consent on file for the channel). The page asks for the link's last day and who it goes to (`SendPanels.tsx`), then queues `POST /api/deliveries` (purpose `completion_certificate` or `warranty`, `agreementId`, `closeoutDocumentId`, mode manual, one idempotency key per intent), approves the draft at once, and hands off (`runSend`, the Payments tab's own function, now taking a closeout document too). The hand-off's `mailto:` or `sms:` link is shown once for the person to open in their own app; the page opens nothing and the app sends nothing. A hand-off the pre-send check stops shows the server's reason. "Mark sent now" and "Mark failed" record the outcome. The row's sent line shows the latest hand-over of that paper.
- Document page (`app/pages/document/bag.ts`): a certificate or warranty now goes to the Closeout tab. A change order stays held, with a sentence that says it is a practice copy until counsel answers. The standalone cancellation notice stays held exactly as before. `sendDrawn` is unchanged.
- Shared files touched: `app/pages/project/payments/save.ts` (`sendBody` and `runSend` take a closeout document too; `handedTo` matches it) and `payments/data.ts` (an optional `closeoutDocumentId` on a hand-over row). The Payments tab behaves as before.
- Reads: the Closeout page also reads `GET /api/projects/:id/deliveries` for the Owner or an Admin, and keeps the agreement page's id, state, contact points and consents (the same agreement read it already made). No server change.
- Words: twelve rows in English and Spanish.

### Decisions
- Carson, 2026-12-14: build with the recommended option; he may change it later. The Closeout tab sends the completion certificate and the warranty through the delivery engine at $0; the Owner's own approval is recorded and no second person is waited on.
- Carson, 2026-12-14: build with the recommended option; he may change it later. Change orders stay unsent: practice copy until counsel answers (Q47), the more protective option.

### Checks
- `npm run typecheck`: exit 0. `npm run port:check`: 109 generated files match. `npm run words:check`: ok.
- `npm test`: 324 files passed, 6125 tests passed, 1 expected fail, 5 skipped, 1 todo.
- Integration (local PostgreSQL with PostGIS): `t15-delivery-sql`, `a38a-link-kinds`, `t15-closeout-documents-api`: 55 passed.
- New unit tests: `tests/unit/a37-closeout-send.test.ts`. An end-to-end step in `tests/e2e/a37-closeout.spec.ts` (the Owner's test) sends the certificate by email, shows the mailto: link and marks it sent; not run locally (needs a database): CI runs it.
- Pixel: the pixel gate and canvas checks draw the sample build (`scripts/sample.mjs`, `app/sample/closeout-design.ts`), which shares no code with the live Closeout page; no generated file and no `design/` file changed, so the references stand.
