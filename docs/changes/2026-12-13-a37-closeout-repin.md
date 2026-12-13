## 2026-12-13: A37 P0, re-pin of Project-Closeout.dc.html (times, dates, names, the sample job and contact as holes; pixel-identical)

Brief: [docs/briefs/a37-closeout-screen.md](../briefs/a37-closeout-screen.md), "Pull requests" item 1 (on branch claude/a37-closeout-screen). Rules: PR 95; precedent [A36a re-pin](2026-12-12-a36a-production-repin.md).

### Pin hash
`design/canvas/v1/SHA256SUMS` and the `design` field of the 5 Project-Closeout entries of tests/visual/goldens/manifest.json (project-closeout-1440x900, project-closeout-390x844, page-closeout-1440x900, page-closeout-390x844, closeout-walkthrough): `d0673312e2ec2bcc60a6824779456bc94106eccad7d4cb4d56da1043e4bb950b` to `0e8772dccbdf5bba4eb0ffe63a04a0b07e596fcfbe48acf69327be28ed413a27`. No other pin moved; no picture changed. `npm run port` rewrote only the Project-Closeout generated files, its page sheet header, the board's logic and the port report's hash.

### Holes (each a whole text node or an attribute; old text)
The design's own PAGE:LOGIC returns exactly the old strings (in `base`, so every job has them; the two that hold the follow-up person's name sit beside `pgFu`), so the sample renders the same. Only PAGE:CONTENT and PAGE:POPUPS changed; the shell's own "As of 10:12 am" and kit copies stay.

- `pgAsOfText` "As of 10:12 am" (`span.sh-asof` in the Checklist header, offline only; the Production re-pin's name).
- `pgStaleLine` "Carson changed this at 10:09 am. Reload to see it, then try again." in seven sheets (this board's wording; the Production board's line is a different sentence under the same name).
- `pgFuDue` "Eli · due Sat Nov 21" and `pgCloseNote` "Closing moves P-1032 to Paid and adds a follow-up task for Eli on Mon Dec 14." (the person's name sits inside, so the whole line is the hole).
- Sample job P-1032: `pgTrioTitle` "Three separate facts · P-1032", `pgWkTitle` "Record the walkthrough · P-1032", `pgRvTitle` "Draft the review request · P-1032", `pgClTitle` "Close the job · P-1032"; the two links "Open Payments" and "Open Production" now read `href={v.pgPayHref}` / `href={v.pgProdHref}` (attributes; `pgProdHref` already existed, `pgPayHref` is new).
- `pgRvTo` "Lee Novak · (605) 555-0132" (`<b>` in the review request's To line). The page can fill it with "unknown" or an empty string for a role that must not see the contact; the wrapper holds only this node, so no CSS changes either way.
- `pgCertNote` "Carson generates and sends the certificate and the warranty." and `pgFuNote` "Carson, Allen and Sales run the customer follow-up." (whole sentences, for Español).
- `pgCallTitle` "Call Lee one week after the walk" (the customer's first name; found by the scan, same rule).
- `pgWatchLabel` (attribute: the storm-watch switch's `aria-label`) "Watch 3310 S Juniper Ln for storms": a sample address the live page would announce (coordinator, 2026-12-13).

`sampleSentinels` plus "Carson", "Allen", "Eli", "Lee", "Novak", "10:12" and "10:09", and a date and time scan (month and day names, `h:mm`, am and pm, 2026, 2027), run over every literal of the generated board: found nothing else. Total: 12 text holes, 3 attribute holes (2 links, the storm-watch label).

### CSS audit
`tests/unit/repin-text-nodes.test.ts` has a Project-Closeout entry (12 text holes, no exemptions). Over the four sheets (tokens, shell, kit, app/styles/pages/Project-Closeout.css) no rule ending in `span`, `*` or a bare pseudo-class reaches any hole's wrapper. No design CSS edited; the page sheet changed only in its pin-hash header.

### Pixels
Same local Chromium, `npm run sample:build` on main ddb3b390 (a second worktree, removed after) and on this change; all 5 Closeout cases of the pixel gate shot with the gate's own `shoot()` and `newCaseContext`: project-closeout-1440x900, project-closeout-390x844, page-closeout-1440x900, page-closeout-390x844, closeout-walkthrough. Each PNG is byte identical before and after (sha256 equal): 0 different pixels. The sheets and the offline stamp are in no case; the CSS audit covers them. The pixel gate runs in CI.

### Live keys for the screen (A37 screen) to set
`pgAsOfText`, `pgStaleLine` (empty live), `pgFuDue`, `pgCloseNote`, the four titles with the real job number, `pgPayHref`, `pgProdHref`, `pgRvTo` (the contact, or "unknown" or empty by role), `pgCertNote`, `pgFuNote`, `pgCallTitle`, `pgWatchLabel`, each built from the real people.

### Checks (local)
`npm run port`, `port:check`, `port:verify-canvas` (pass), `repin-text-nodes` and `a1a-pin` (87 passed), `npm run words:check` (6877 keys, twins), `npm run typecheck`, `npm test` (5534 passed), `npm run build` then `client-bundle.test.ts` (52 passed).
