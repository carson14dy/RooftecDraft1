## 2026-12-13: A36a-1b P0, re-pin of Project-Payments.dc.html (the sentences that name Carson as holes; pixel-identical)

Rules: PR 95; precedents [A37 Closeout re-pin](2026-12-13-a37-closeout-repin.md) and [A36a Production re-pin](2026-12-12-a36a-production-repin.md).

### Pin hash
`design/canvas/v1/SHA256SUMS` and the `design` field of the 10 Project-Payments entries of tests/visual/goldens/manifest.json: `f931e41d0dc2cee72d7d7d792d1d6981625e216de4ca98a5ec16895f23a7735a` to `15111021c95dc2158e74c60dfd82cfea3901fa8fdc4e7164c4372f76e1f29752`. No other pin moved; no picture changed. `npm run port` rewrote only the Project-Payments generated files, its page sheet header, the board's logic and the port report's hash.

### Holes (old text; the design's PAGE:LOGIC returns exactly it, so the sample renders the same)
- `pgWdPropRule` "A proposed day does not move the lien deadline until Carson accepts it." (`p.pg-meta`).
- `pgHandNote` "Each hand-over starts as a draft Carson approves, then is marked handed. Reminders never go out by themselves." (hand-overs list).
- `pgHoNote` "It is saved as a draft. Carson approves it, then marks it handed once it is in the customer’s hands." (hand-over sheet).
- `feeAria` (attribute, a key of the ledger row beside `feeLabel`): the processing-fee chip's `aria-label` "Processing fee, unknown. Carson reads it from the payment account’s pricing screen. Open the setting".

### Live page before this change
The four were literals of the generated page, so the live page printed "Carson" in each (the fee chip's label only on a row with `fee` true; the live ledger sets `fee: false`). Now `app/pages/project/payments/repin-keys.ts` sets the three sentences naming "the Owner or an Admin" (`t()`, with `app.*` keys in public/words en and es), and the ledger row sets `feeAria: ""`. `npm run words:sync` also reordered five existing `app.*` lines in both word files (no text changed).

### CSS audit
`tests/unit/repin-text-nodes.test.ts` has a Project-Payments entry (4 text holes: the three above and `pgStaleLine`, no exemptions). No rule of the four sheets ending in `span`, `*` or a bare pseudo-class reaches a hole's wrapper. No design CSS edited; the page sheet changed only in its pin-hash header.

### Pixels
Same local Chromium, `npm run sample:build` on main 1842d721 (a second worktree, removed after) and on this change; all 10 Project-Payments cases shot with the gate's own `shoot()` and `newCaseContext`: page-payments-1440x900, page-payments-390x844, payments-es, payments-record, role-payments-gabe, role-payments-gabe-390x844, role-payments-eli-1440x900, role-payments-eli-390x844, role-payments-gc, role-payments-gc-390x844. Each PNG is byte identical before and after (sha256 equal). The pixel gate runs in CI.

### Checks (local)
`npm run port`, `port:check`, `port:verify-canvas`, `repin-text-nodes` and `a1a-pin` (91 passed), `npm run words:check` (7296 keys, twins), `npm run typecheck`, `npx vitest run tests/unit` (4697 passed), `npm run build` then `client-bundle.test.ts` (55 passed).
