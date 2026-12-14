## 2026-12-14: Owner finish, the stored notice of cancellation sent on its own

Brief: [docs/briefs/owner-finish-notice-send.md](../briefs/owner-finish-notice-send.md). Branch `claude/owner-finish-notice-send`. Tier L (a legal notice, the delivery engine); the plan gate passed 2026-12-14.

### Scope
- Migrations `192_notice_purpose.sql` (the enum value `cancellation_notice`) and `193_notice_delivery.sql`: `delivery_bound_files` gives the purpose the stored `notice` file alone; `delivery_recheck` treats it like an executed copy (an executed agreement; no "already executed"); `delivery_guard` adds a branch (executed agreement only, a manual delivery only) and one file where an agreement has two. Each function is rewritten from its stored definition with each edit counted (the 112 pattern). No table or column, so the export and restore lists stand. No constraint that A60a's tagged tables would need.
- Domain (`packages/domain/src/delivery.ts`): the purpose, `isNoticePurpose`, the notice-only `boundFiles`, the recheck's executed-agreement rule, the entered-day-only link expiry, the message and subject.
- Server (`server/deliveries.ts`): the purpose is accepted at `POST /deliveries` for the Owner or an Admin only (`delivery.send`); an executed agreement only (409 `agreement_closed` otherwise); a recorded handover only (400 on `simulated`); the Spanish hold applies at the queue, at approve and at the hand-off; no version is issued by a notice delivery. `server/public-links.ts`: a link carrying the notice alone is a paper link (a documents link, never consent or signing; 410 only when the agreement is voided).
- Agreement tab (`app/pages/project/agreement/`): the notice row's "Send…" is on for the Owner or an Admin, on an executed agreement with a stored notice, and opens the existing send panel with purpose `cancellation_notice` (no mode choice, the link day typed, no valid-until cap); the row's `sent` line shows the latest notice delivery; the delivery log names the purpose. The contract row keeps `sendOn` false. No generated or design file changed.
- Document page (`app/pages/document/bag.ts`): a standalone notice's Send goes to the Agreement tab.
- Customer link page (`app/pages/customer-link/bag.ts`): a link carrying the notice alone writes no "print, sign and return" line (it would read as an instruction to cancel).
- Words: seven rows in English and Spanish (`app.*`). Customers panel and delivery-view labels name the purpose.

### Unchanged, on purpose
The notice's wording, stored bytes and fingerprint; the templates; every clock (`server/clocks.ts`: CLK-3 from `executed_at`, CLK-4 business days). A notice delivery starts, stops and moves no clock, step, status, gate or version, and nothing reads it as "notice given"; the oral-notice record (p54) is untouched. The `agreement`, `reminder` and `executed_copy` purposes send what they sent. The pre-send recheck (CG5) runs on the hand-off as for every purpose.

### Decisions
- Carson, 2026-12-14: build with the recommended option; he may change it later. The Agreement tab sends the stored notice of cancellation on its own, on an executed agreement only, through the delivery engine at $0; its wording, bytes and every clock are unchanged.
- Plan gate, 2026-12-14: allowed only while the agreement is `executed` (before signing the notice already travels with the agreement, so a lone copy then is the less protective reading).
- Builder's more protective choices (for Carson to confirm): the notice's link day is the typed day alone, never capped by the quote's valid-until day (long past on an executed agreement; a cap would refuse the customer a copy); the message carries no date or "link works until" text (a date beside a notice of cancellation could be read as a deadline); a notice is never simulated; a link carrying the notice alone stays open after a change order and after a cancellation, closing only if the agreement is voided; the customer page writes no instruction about the notice.

### For counsel
- A copy sent after both cancellation windows have ended: no clock gate is added, so it is allowed.
- The customer link page for a notice-only link: its heading ("Your documents"), the expiry line ("Works until the end of ...", printed beside the notice) and the fingerprint line.
- The message wording: "<Company>: your roof replacement notice of cancellation for <property>: <link>"; subject "<Company>: your notice of cancellation".

### Checks
See the task record.
