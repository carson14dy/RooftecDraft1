## 2026-12-14: Owner reach, Pricebook Retire and the Document's Send

Brief: [docs/briefs/owner-reach-retire-send.md](../briefs/owner-reach-retire-send.md). Branch `claude/owner-reach-retire-send`.

### Scope
- Pricebook (`app/pages/pricebook/`): Retire calls `PATCH /api/pricebook/products/:id` with `{ active: false, revision }`, reloads the list and shows the toast; the server's refusal sentence shows as the other writes' do.
- Document (`app/pages/document/`): Send by email / by text goes to the job tab that sends the kind through `server/deliveries.ts` (`sendRoute`): quote to Quote, agreement to Agreement, invoice, receipt and credit memo to Payments. Certificate, warranty, change order (no tab sends one), a standalone cancellation notice, any other kind, and a document on no job are held with a true sentence ending "Nothing was sent." `sendDrawn` (who sees the buttons) is unchanged. No server change, no message or link built on the page.
- Words: five rows in English and Spanish.

### Decisions
- Carson, 2026-12-14: build with the recommended option; he may change it later. The Document's Send uses the existing delivery engine through the tab that sends each kind; no paid service.
- Carson, 2026-12-14: build with the recommended option; he may change it later. Pricebook Retire uses the product's existing PATCH route.

### Checks
- `npm run typecheck`: exit 0. `npm run port:check`: 109 generated files match. `npm run words:check`: ok.
- `npm test` in the builder's worktree: 6092 passed; `font-host` failed for the environment (no `node_modules` there); one run timed out on `words.test.ts`, which passes alone. CI is the evidence of record.
- `tests/e2e/a32-document.spec.ts` updated (Send by email on a quote lands on the Quote tab), not run locally (no database): CI runs it.
