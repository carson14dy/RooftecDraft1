# Owner 11: no design sample text in the live shell sheets

- **Task and approval:** Carson's direction of 2026-12-14 (a private app for the Owner, every screen real); lane owner 11 started by the coordinator on 2026-12-15. Open item "Found by A35a (2026-12-10)".
- **Goal and files:** the kit sheets live pages open draw real values, not the design's sample text, with the pictures unchanged. Re-pin: `design/canvas/v1/*.dc.html` (29), `SHA256SUMS`, `tests/visual/goldens/manifest.json` (design fields), regenerated `app/ui/**`, `app/styles/**` headers, `fixtures/canvas/registry.ts` header, the port report. Live values: `app/shell/kit-text.ts` and the openers in `app/pages/**` and `app/shell/lead-sheets/new-lead.ts`, `closeout/SendPanels.tsx`, `quote/Quote.tsx`, `public/words/*.json`. Tests: `owner11-shell-holes`, `owner11-live-kit-text`, `client-bundle`, and the page bag tests.
- **Effort:** tier M. Agents: Explore (2), builder (2: re-pin, live values), checker (2), reviewer (1). There was no strike gate.
- **Checks and defects:**
  - Local: `typecheck`, `port:check` (109 files), `port:verify-canvas`, `words:check` (7962 keys), `constants:check`, `secrets:check`, `licenses:check`, `npm run build` and `client-bundle` all passed.
  - `npm test`: 6371 passed and 1 failed. The failure was the opener guard on `closeout/bag.ts`; after the fix, its file and `a37-closeout-bag` pass (45 tests).
  - Defects found and fixed: a helper comment quoted the samples (`design-leftovers`); the sheets-chunk check read the server build, which holds every page; the callback placeholder was in a form its parser rejects (reviewer); the Quote send placeholder was a sample day (reviewer nit).
  - The pixel gate and canvas checks could not run here (no browser image), so CI holds the pixel proof.
  - No rev 17 exit line is touched.
- **Wall clock:** not measured.
- **Provider wait and user wait:** not measured.
- **Cost:** $0.
