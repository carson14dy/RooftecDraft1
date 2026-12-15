## 2026-12-15: Owner 11, no design sample text in the live shell sheets

Task record: [docs/tasks/owner11-no-sample-text.md](../tasks/owner11-no-sample-text.md). Branch `claude/owner11-no-sample-text`. Brief: [docs/briefs/owner11-no-sample-text.md](../briefs/owner11-no-sample-text.md). Precedent: [A37 re-pin](2026-12-13-a37-closeout-repin.md).

Open item "Found by A35a (2026-12-10)": the generated shell sheets (`app/ui/generated/_shell/Sheets.tsx`, loaded statically by Settings and on demand by Materials and Pricebook) drew the design's sample text live: "Thu Nov 12", "Thu Nov 19" (Move delivery), "Carson DeYoung edited it at 10:09 am." and more. Carson, 2026-12-14: a private app for the Owner, every screen real.

### Pin hash
The shared blocks `KIT:SHEETS` and `SHELL:KIT` (markup and its logic) changed in `_Shell.dc.html` and were copied byte for byte into all 29 pinned files (`port:verify-canvas` check 2). `design/canvas/v1/SHA256SUMS` moves on all 29 lines (`_Shell.dc.html`: `497006d1…` to `efa00095…`), and so do the `design` fields of the goldens manifest. No picture changed; no `--replace` ran.

### Holes (old text in brackets; the design's own logic returns exactly that text, so the sample build draws the same)
- Placeholders `kitPh.back` (Mon Nov 16, P-101), `kitPh.due` (Mon Nov 16, P-26, P-102), `kitPh.date` (Mon Nov 16 on P-20, Thu Nov 19 on P-76, Tue Nov 17 on P-94), `kitPh.start` and `kitPh.end` (9:00 am, 10:00 am, P-20), `kitPh.day` (Thu Nov 12, P-68), `kitPh.ddate` (Thu Nov 19, P-76), `kitPh.until` (Nov 30, 2026), `kitPh.untilEg` (For example, Nov 30, 2026), `kitPh.earlier` (Fri 4:30 pm).
- Text `kitStaleLine` (This changed since you opened it. Carson DeYoung edited it at 10:09 am.), `kitTx.setsThis` (Carson sets this.), `kitTx.accountable` (Carson changes who is accountable.), `kitTx.tarpPrice` (unknown · Carson), `kitTx.mergeWho` (Carson merges records.), `kitTx.handed` (Handed 10:14 am, awaiting confirmation.), `kitTx.confirmNext` (Next: Carson confirms with the customer.), `kitTx.rulesNote` (Rules pack 0.1 · holiday table 2026 to 2028 · Times are Central.).

### Live values (`app/shell/kit-text.ts`, `kitLive(today, stale?)`, spread by every live opener)
Building drawer, Index merge, New lead, Payments, Production (and its change order), Materials, Closeout, Lead, Measure and Quote.
- Every date placeholder: today's day in the company's time zone, as "Dec 15, 2026", the form each sheet's own day parser reads. Pages with no clock (drawer, Index, New lead) draw no date field live and get an empty placeholder.
- `kitStaleLine`: the page's own stale line (Lead and Measure: the editor's real name and time), else "This changed since you opened it." (the existing word).
- Person sentences: the role, not a name ("The Owner sets this.", "The Owner changes who is accountable.", "The Owner merges records.", "Next: confirm with the customer."); `tarpPrice` "unknown"; `handed` and `rulesNote` empty (no live sheet draws them).
- Closeout's send panel placeholder (`SendPanels.tsx`), `t("Thu Nov 12")`, is today's day by the same rule.
- New words with Spanish: `app.the-owner-sets-this`, `app.the-owner-changes-who-is-accountable`, `app.the-owner-merges-records`, `app.next-confirm-with-the-customer`, `app.for-example-x`.

### Checks added
- `tests/unit/owner11-shell-holes.test.ts`: every string literal of the generated `Sheets.tsx` and `Kit.tsx` (text and attributes, read with the TypeScript parser) is free of dates, times and sample names, with no exemptions; each hole is read from the bag.
- `tests/unit/client-bundle.test.ts`: every build file that holds the sheets block (marker `kit-p59-h`), on-demand chunks included, holds none of the old sample sentences, and at least one such file exists. The old sentinel read only named sample customers and jobs.
- `tests/unit/owner11-live-kit-text.test.ts`: the helper's values, word parity, and that each opener spreads it; the page bag tests assert their own values.

### Choices made for Carson
Each is "Carson, 2026-12-14: build with the recommended option; he may change it later":
1. A date placeholder shows today's date (a real example in the form the field accepts), not a sample day and not an empty field.
2. Sentences that named the sample owner name the role ("The Owner …").

### Not done (listed in open-items)
- `SHELL:HEADER`: "As of 10:12 am" (offline stamp) and "Back to Carson" (view-as) are still literals.
- The page boards' own blocks (Settings, Reports, Team Hub People) carry the same stale sentence, and `_shell/Popups.tsx` a sample booking card: each needs its board's re-pin. The client-bundle check reads the client files that hold the sheets block; the server build is one file with every page, so it is left to the sample-name sentinel until those re-pins.
- The day parsers' error hints still give a sample day as the example ("like Thu Nov 12") in `payments/save.ts`, `production/save.ts`, `permit-save.ts`, `co-save.ts` and `closeout/save.ts`.

### Checks
Recorded in the task record and the pull request.
