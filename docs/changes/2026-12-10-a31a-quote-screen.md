## 2026-12-10: A31a screen, the quote's version life on the new screen (with A31b's controls)

- **Scope:** `/projects/:id/quote` in the office layout draws the generated `Survey2-Quote` page on real data (`app/pages/project/quote/`); the old screen and four quote components retire; the cost and margin warnings reach only roles that read costs (E1); `design/canvas/v1/Survey2-Quote.dc.html` re-pinned. Task record: [A31a-screen](../tasks/A31a-screen.md). Brief: `docs/briefs/a31a-quote-screen.md`.
- **Ours (A31a lane, 2026-12-10, recommended option), for Carson to overrule:**
  - The cost and margin warning codes (overhead, margin, floor, cost scope, overrides, steep add-on, excise, missing or unavailable prices) are withheld from the General contractor only (plan A31a: Jaran never gets "the margin warning"). Every office role that reads the quote keeps them, because `docs/spec/c-asphalt.md:51` puts the margin-floor warning in front of the approver, the Project manager included, and `estimate.read` carries warnings (`server/authorize.ts:60`). A first version withheld them from every role without `cost.read`; the done gate caught it and it was narrowed before merge.
  - The drawn P-1041 branch of the design runs live, because only it holds history, compare and accept; its five drawn-sample cards (roof plan, pitch scale, inspection, "What the customer asked", Materials), the Owner's "Adjustments" fieldset (discounts, excise, overhead override, back-solve: no engine behind them), the warranty legend and the margin-floor row are behind show keys, off live.
  - Acceptance methods: signed paper to `signed_paper`; `signed_pdf_returned` only with a signed PDF attached; an email or text reply, or in person, to `other` with the channel word in the note.
  - The steep add-on label names the chosen section's own pitch, not the LAB-2 threshold (no setting value reaches the page).
  - Withdraw asks for a reason on the page, though the engine takes a default.
- **Held back:**
  - **E2, Sales and Project manager hand-over:** migration 059's guard lets only the Owner or an Admin move a version to `issued`, and `/handoff` and `/outcome` use `delivery.send`; it needs a migration number outside the lane's used-up 050–059 block, requested from the coordinator in the lane's turn reports. The page keeps the hand-over control for the Owner and an Admin meanwhile.
  - The legacy logic file (the sample build needs it); Sales "submit with a note" (D54).
- **Open items:** under "A31a screen" in `docs/plan/open-items.md`.
- **Checks:** see the task record.
