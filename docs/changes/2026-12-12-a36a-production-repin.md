## 2026-12-12: A36a P0, re-pin of Project-Production.dc.html (dates, times, names and the job number as holes; pixel-identical)

Brief: [docs/briefs/a36a-production.md](../briefs/a36a-production.md), "Re-pin (P0)" (on branch claude/a36a-production). Rules: PR 95; precedents [A47](2026-12-10-a47-index-repin.md), [A42c](2026-12-12-a42c-phone-repin.md), A35a and A34c.

### Pin hash
`design/canvas/v1/SHA256SUMS` and the `design` field of the 2 Project-Production entries of tests/visual/goldens/manifest.json (page-production-1440x900, page-production-390x844): `7b83212e373d599f1eced77804e2c2f260dca49a8bc9d8730e0a8a7ff9940141` to `e2bae0aa8c34cc9da0a5ad726fb55919734b0ec12cd2aed1ecd32117d53327b8`. No other pin moved; no picture changed. `npm run port` rewrote only the Project-Production generated files, its page sheet header, the board's logic and the port report's hash.

### Holes (each a whole text node or an attribute; old text)
The design's own PAGE:LOGIC returns exactly the old strings (before `pgReady`; `pgWoPublishLine` beside `pgWoNext`), so the sample renders the same. All sit in PAGE:CONTENT or PAGE:POPUPS; the shell's and kit's own copies of the stale line and "Carson sets this" are not this board's and stay.

Time and date:
- `pgAsOfText`: "As of 10:12 am" (`span.sh-asof`, offline only).
- `pgStaleLine`: "This changed since you opened it. Carson DeYoung edited it at 10:09 am." in eight page sheets (the same hole the Payments re-pin named).
- Placeholder attributes (`placeholder={v.x}`, as A35a's `pgPlDate`): `pgPlApplied` "Thu Nov 12", `pgPlIssued` "Mon Nov 16", `pgPlFinaled` "Fri Nov 20", `pgPlIReq` "Thu Nov 12", `pgPlIDay` "Mon Nov 16", `pgPlIWin` "8:00 am to 12:00 pm", `pgPlWoDay` "Thu Nov 19", `pgPlWoTime` "7:00 am to 5:00 pm", `pgPlWdDay` "Thu Nov 12".

Text naming the General contractor ("Jaran") or the Owner ("Carson"), for the page to fill with the real person's name:
- `pgDecGoText` "Record a decision for Jaran…" (button); `pgDecTitle` "Record a decision for Jaran" (PG-81 heading); `pgDecLegend` "What Jaran answered".
- `pgVersionNote` "Published versions never change. A change is a new version, and Jaran answers again."
- `pgWoPublishLine` "Publishing makes work order v2 and asks Jaran to answer again. Earlier versions stay as they were." (one node now; was text, `pgWoNext`, text).
- `pgLienNote` "Only a day Carson accepts counts toward the lien date."; `pgWdCountNote` "It counts once Carson accepts it. A proposed day never moves the lien date."; `pgNoNote` "Only Carson or an Admin records No, with a reason."
- A36b's change-order cards: `pgCoPriceNote` "Carson sets the customer price before he approves it."; `pgCoAmendNote` "It amends the contract and never changes it. Carson approves every change order before it goes anywhere."

The sample job number (a `sampleSentinels` hit): `pgSignTitle` "Sign off: ready to start · P-1036", `pgHcTitle` "Add what the crew found · P-1036".

`sampleSentinels` plus "Jaran", "Carson", "10:12" and "10:09", run over every literal of the generated board, found nothing else (the "P-1036" and names in the design's logic are not literals of the page). Date and time scan (month and day names, `h:mm`, am and pm, 2026 and 2027): only the lines above. Placeholders "450.00 or -180.00", "42", "120.00", "2", "not entered" and "customer price, like 120.00" are not dates, times or names and stay.

Kept literal: none of the listed ones. Total: 14 text holes, 9 placeholder holes.

### CSS audit
`tests/unit/repin-text-nodes.test.ts` has a Project-Production entry (14 text holes, no exemptions). Over the four sheets (tokens, shell, kit, app/styles/pages/Project-Production.css) no rule ending in `span`, `*` or a bare pseudo-class reaches any hole's wrapper (descendant, child and sibling selectors checked over each hole's ancestors). The placeholders are attributes: no wrapper. The attribute holes have no wrapper to style and no source-guard line of their own; the generated source shows `placeholder={v.pgPl...}`.

### Pixels
Same local Chromium, `npm run sample:build` on main e1cd2a8f (a second worktree, removed after) and on this change; both Project-Production cases of the pixel gate shot with the gate's own `shoot()` and `newCaseContext`: page-production-1440x900 and page-production-390x844. Each PNG is byte identical before and after (sha256 f5f6e493... and fe4979e0...): 0 different pixels. The sheets and the offline stamp are in no case; the CSS audit covers them. The pixel gate runs in CI.

### Live keys for the screens (A36a-1, A36a-2) to set
`pgAsOfText` ("As of <time>"), `pgStaleLine` (empty live: the banner is never drawn), the nine `pgPl…` placeholders, and each name or job-number sentence above built from the real General contractor's name, the Owner's name and the job's number.

### Checks (local)
- `npm run port` (5 files written), `port:check`, `port:verify-canvas` (all pass), `tests/unit/repin-text-nodes.test.ts` and `a1a-pin.test.ts` (83 passed), `npm run words:check` (6570 keys, twins), `npm run build` then `tests/unit/client-bundle.test.ts` (52 passed).
