# Brief: Owner 11, no design sample text in the live shell sheets

Project: Rooftec
Tier guess: M
Skill stack: Screen polish

## Goal
The kit sheets the Owner opens on live pages (New lead P-15, building drawer P-101, Record a work day P-68, Move delivery or install P-76, Create a callback P-94, Merge two records P-126, the generic kit sheet's stale alert) draw real values or plain words, never the design's sample dates, times or "Carson DeYoung" sentences. The sample build draws the same pixels as before.

## Why
Open item "Found by A35a (2026-12-10)" (docs/plan/open-items.md): `app/ui/generated/_shell/Sheets.tsx` carries sample text ("Thu Nov 12", "Carson DeYoung edited it at 10:09 am.", "Thu Nov 19") into production. Carson, 2026-12-14: a private app for the Owner, every screen real. The fix the open item names is a re-pin of the shell template.

## Scope
- In: a re-pin of the shared blocks `KIT:SHEETS` and `SHELL:KIT` (and `SHELL:LOGIC` for the sample values) in all 29 pinned design files; the live fills on every live opener; `closeout/SendPanels.tsx:207`'s placeholder `t("Thu Nov 12")` (same class); checks.
- Out: `SHELL:HEADER` ("As of 10:12 am", "Back to Carson"): listed as an open item, not built here. Sheets no live page opens get holes (the check is simpler) but no live fill.

## The holes (names are fixed; both tickets use them)
| Key | Old text (the design's sample value, returned by SHELL:LOGIC) | Where |
|---|---|---|
| `kitPh.back` | Mon Nov 16 | P-101 `kit-f-back` placeholder |
| `kitPh.due` | Mon Nov 16 | P-26 and P-102 `kit-f-due` placeholder |
| `kitPh.date` | Mon Nov 16 (P-20), Thu Nov 19 (P-76), Tue Nov 17 (P-94) | `kit-f-date` placeholder; the logic returns the open sheet's value |
| `kitPh.start`, `kitPh.end` | 9:00 am, 10:00 am | P-20 |
| `kitPh.day` | Thu Nov 12 | P-68 `kit-f-day` |
| `kitPh.ddate` | Thu Nov 19 | P-76 `kit-f-ddate` |
| `kitPh.earlier` | Fri 4:30 pm | `Kit.tsx` `kit-f-earlier` placeholder |
| `kitStaleLine` | This changed since you opened it. Carson DeYoung edited it at 10:09 am. | P-26 and the generic kit sheet (`Kit.tsx`) |
| `kitTx.setsThis` | Carson sets this. | P-70 and `Kit.tsx` |
| `kitTx.accountable` | Carson changes who is accountable. | P-26 |
| `kitTx.tarpPrice` | unknown · Carson | P-15 TARP chip |
| `kitTx.mergeWho` | Carson merges records. | P-126 |
| `kitTx.handed` | Handed 10:14 am, awaiting confirmation. | `kitG2.handed` |
| `kitTx.confirmNext` | Next: Carson confirms with the customer. | P-76 |
Any further sample literal the scan finds in `KIT:SHEETS` or `SHELL:KIT` becomes `kitTx.<name>` the same way and is reported.

## Live fills (Carson, 2026-12-14: build with the recommended option; he may change it later)
- Every date placeholder: today's date in the company's time zone, in the form the field's parser accepts (the pages' own day text where the parser takes it). Time placeholders: none live.
- `kitStaleLine`: the existing word `app.this-changed-since-you-opened-it` ("This changed since you opened it.").
- Person sentences: the role, not a name ("The Owner sets this.", "The Owner changes who is accountable.", "The Owner merges records.", "Next: confirm with the customer."), each an `app.` word with Spanish.
- `kitTx.tarpPrice`: the live chip's real value, or the word "unknown" when there is none.

## Constraints
- Pixel goldens never change (no `--replace`; `design-ref/` is not in the repo). The sample build must draw byte-identical pictures: SHELL:LOGIC returns exactly the old strings.
- `KIT:SHEETS`, `SHELL:KIT` and `SHELL:LOGIC` must stay identical in all 29 design files (`port:verify-canvas` check 2). Edit `_Shell.dc.html`, then copy each block's body into the other files with a script.
- Precedent: docs/changes/2026-12-13-a37-closeout-repin.md (SHA256SUMS, the goldens manifest `design` fields, `npm run port`, `tests/unit/repin-text-nodes.test.ts`, the port report hash).
- No new dependency. Words: every new `app.` key in both `public/words/en.json` and `es.json`.

## Acceptance checks
- [ ] `npm run port:check` and `npm run port:verify-canvas` pass
- [ ] a new unit test finds no date, time or sample-person literal in `app/ui/generated/_shell/Sheets.tsx` or `Kit.tsx`
- [ ] `tests/unit/client-bundle.test.ts` (after `npm run build`) finds none of the old sample sentences in any build file that holds the sheets block, on-demand chunks included
- [ ] bag tests: each live opener sets its `kitPh`/`kitTx`/`kitStaleLine` values; Spanish parity (`npm run words:check`)
- [ ] `npm run typecheck`, `npm test` pass; the pixel gate and canvas checks pass in CI (0 different pixels)
