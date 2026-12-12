# Brief: A38, the Customer link page (screen)

Project: Rooftec. Tier: L (a public page, legal sentences, a money paper's amount, the link token).

## Goal
The public customer link `/l` renders the ported `Customer-Link` page (`app/ui/generated/Customer-Link.tsx`) on live data in a public module outside every layout, as the A32 Document screen does. It covers every state (current, expired, withdrawn or revoked, not current, no token) and every link kind (quote, agreement review and sign, the executed copy, change order, certificate, warranty, invoice, receipt, credit memo). The old `app/routes/link.tsx` screen is retired, with its consent and sign flows kept on the new page.

## Why
Plan A38 (grep "**A38 · " in docs/plan/rooftec-app-plan.md, ~1731-1736). Binding dated lines: docs/changes/2026-12-10-A38a.md (money shown only from the stored paper; not current per kind; the payee is `{{company_display_name}}`, D15; the public answer is an allowed list of keys) and docs/changes/2026-12-12-A38.md. Pattern: the A32 Document screen (`app/routes/document.tsx`, `app/pages/document/`, docs/tasks/A32-screen.md).

## Scope
- In:
  1. A public route module for `/l` (same path, so every link already sent keeps working), outside every layout, with no office shell. It mounts the generated page with `app/pages/customer-link/` (`bag.ts` pure, `data.ts`, `words.ts`, `repin-keys.ts` if sample text needs holes). It reads `GET /api/public/link` and `/files/:sha256`, and posts `/consent` and `/sign` with the `x-rooftec-link` header as today. The token is never put in a URL path, a log line or the page's HTML.
  2. Every state's words from the server's codes (unavailable, expired, withdrawn or revoked, not current, no token) in the page's words; each kind's title and files; the consent and simulated typed-name signing as the old page did; the executed copy when an `execution_record` file exists.
  3. Invoice: the amount due from the stored invoice paper only (not the ledger), added to the public answer as one allowed key on an invoice link (extend A38a's allowed-key test), plus "Pay by check to {company display name}" (D15). No card field, no pay button, no payment-service call while the service is off (A38b adds the pay link). Unknown never shows as $0.00.
  4. Legal sentences follow A32's rule: the drafted wording, with "pending counsel" where the draft marks it. No new wording is written; a sentence the design has but no draft holds stays out, with a dated line.
  5. Retire `app/routes/link.tsx`; re-point its tests (the integration, unit, e2e and visual lists in the A38 change note); `app/routes.ts`, `app/shell/links.ts`, `app/sample/addresses.ts` updated.
  6. Tests: bag per state and kind; the token never in a log (capture the server's log output during a link read and assert the raw token is absent) or the HTML; no office shell and no dollar literal (no hard-coded "$" amount, no sample figure) in this page's client bundle; the invoice amount from the stored paper; the allowed-key list; words in both files.
- Out: the pay link (A38b); Send controls (A34d1, done); new wording; the Document screen.

## Constraints
No new dependencies. Synthetic data only. Local database as in A33b's brief. Run heavy checks one at a time. Report cap 15 lines.

## Acceptance checks
`npm run typecheck`; `npm test`; `npm run words:check`; `npm run port:check`; `npm run secrets:check`; `npm run build`; integration `t13-review-server`, `t13-review-f46`, `t14-review-f29`, `a38a*`; e2e `t13-review-link`, `t13-frame-guard`, `t13-agreement`, `design-cream-review-R4` re-pointed; the pixel gate and canvas checks for `Customer-Link` (CI).
