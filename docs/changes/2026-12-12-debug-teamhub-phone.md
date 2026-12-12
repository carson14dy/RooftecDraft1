## 2026-12-12: Team Hub and canvass phone walk fixes

Branch `claude/debug-teamhub-phone`. Found walking the production build. Local checks ran on Node 22 and PostgreSQL 16; CI is the authority.

- **1. "Back online." after an online save.**
  - Repro: sales with a licence, 390px, `/canvass/phone`, tap a Door result tile such as Interested. The toast read "Back online. 1 door result sent." and replaced "Saved on ..., on this phone."
  - Cause: `runSync` in `app/pages/canvass/phone/CanvassPhonePage.tsx` said "Back online." whenever a send moved or held anything; `record()` sends after every save.
  - Fix: a `wasOffline` ref is set by the `offline` event, a start without signal and a failed read of the server; `syncNotice` (`app/pages/canvass/phone/values.ts`) gives the words only when it is set. An online save that is sent says nothing more (its "Saved on" message stays). A result the server holds is still told, without "Back online.".
  - Test: `tests/unit/debug-teamhub-phone.test.ts` (group 1). The offline queue, reload and sent-once expectations of `tests/e2e/a42c-canvass-phone.spec.ts` are untouched (not run here, see open items).
- **2. Empty job chip in the customer panel.**
  - Repro: a General contractor opens a customer whose job is not assigned to him. The panel drew a link with no text, pointing at the page itself (`href=""`).
  - Cause: `panelValues` (`app/pages/team/customers/panel.ts`) gave `jobHref: ""` with no job, and the generated panel always draws the chip.
  - Fix: `jobHref` is `undefined` with no job (the link has no `href`), and the hand-written `app/styles/team-customers-fit.css` hides `.th-job:not([href])`. What each role may see is unchanged.
  - Tests: the same file (group 2); `tests/unit/customers-values.test.ts` now expects `jobHref: undefined` for no job.
- **3. Long name with no spaces at 390px.**
  - Cause: `.th-tth` is `white-space:nowrap` with ellipsis in the ported sheets, and the merge picker rows had no `min-width:0`.
  - Fix: the same hand-written sheet lets `.th-tti`, `.th-tsub` and `.th-pk` text shrink and break anywhere (`overflow-wrap:anywhere`). It loads after the two ported sheets in `app/routes/team-customers.tsx`. No ported or generated file changed.
  - Test: group 3 checks the rules and the load order. The real width was not measured in a browser.
- **Red then green:** the new test file failed 7 of 7 on the unfixed code and passes after the fix.
- **Open items:** the e2e specs and a 390px browser look were not run in this lane (no browser session); the generated panel still draws the hidden chip in markup. Who may see which job (the General contractor case) is Carson's question and is unchanged.
