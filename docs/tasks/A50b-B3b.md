# Task record: A50b B3b, Settings on REWRITTEN

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | B3b of the A50b brief ([docs/briefs/a50b-shell.md](../briefs/a50b-shell.md)), A50a's T4: the sample build draws Settings through `app/pages/settings/values.ts` on a fixture client (`app/sample/settings-client.ts`), `Settings` joins the port tool's REWRITTEN list (A50b), `app/ui/legacy/Settings.logic.ts` is gone, and the Settings pictures are unchanged. |
| Approved | Carson DeYoung: working through the plan's tasks in order without stopping (2026-11-06). Assigned by the coordinator, 2026-12-10. |
| Branch | the Settings-rewritten branch of A50b, from main `bc8e4b5`. |
| Effort, wall clock, provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or paid tier, no package added. |
| Legal audit | None needed: no customer document, rule pack, clock value, licence value or paperwork wording changes. The sample build's text is the design's own. |

## What was built

- **`app/sample/settings-client.ts` (1,255 lines) and `app/sample/settings-design.ts` (548 lines).** The class the sample frame mounts for Settings. It builds a `SettingsInput` at runtime from the sample registry (the 64 settings lines, the company, the legal contacts, the words, the warranty, the Roles matrix and the Payments state) and the design's text, calls `settingsValues()`, then lays the design-only state over the result. The design's text that is neither in the registry nor in `app/pages/settings/` is in `settings-design.ts`, one text to a line. The behaviours the sample frame's hooks gave Settings (the pane strip and the `#set-` ring after the faces have loaded, no pass after unmount, the address written once the board mounts) are the class's own methods now; the address after a pane button is the frame's `pgGo` wrapper, as before.
- **`app/sample/screen.tsx`:** `logicFor("Settings")` returns it, handing over the design's shared shell logic from the screen's own glob (below). The `if (file === "Settings") syncPath()` line is the class's `pgMount`.
- **`app/sample/office.tsx`:** the wrappers for `pgNavShow` and `pgRingGo` are gone: a search of `app/ui/legacy/*.logic.ts` finds neither name in any other board. The `pgGo` wrapper and its `onAddress` option stay, because two other boards define `pgGo` (Tools' tabs, `Tools.logic.ts`, and the project page, `Survey2-Project.logic.ts`) and get their address written by it. `pgScrollEnd`, `$gone`, `pgMount` and `pgUnmount` stay: the Team Hub boards use them.
- **`tools/port/port.mjs`:** `REWRITTEN = { SignIn: "A24", Settings: "A50b" }`. `npm run port` removed `app/ui/legacy/Settings.logic.ts` (537 lines, 66,272 bytes) and updated the port report (the hits of that file, "bell 2; DeYoung 6", leave the list; the legacy count goes from 30 to 29).
- **Tests:** `tests/unit/sample-settings-client.test.ts` (15 tests) replaces `tests/unit/sample-settings-strip.test.ts`. The strip file's A7d `pgScrollEnd` case lives on in `tests/unit/sample-office-hooks.test.ts` (4 tests: the A7d scroll, a board without one, the `pgGo` address write, and no wrapper for the strip or ring). `tests/unit/rewritten-logic.ts` is the one place the tests that load every board's logic get a rewritten board's class; `port-boards`, `shell-bag`, `draft-host`, `kit-design` and `signin-logic` read REWRITTEN instead of naming Sign in. `kit-design` keeps Settings in both of its comparisons (the kit's rules with and without the kit), now on the sample's class.

## The base class

`SampleSettings` extends the design's `ShellLogic` (`app/ui/legacy/_shell.logic.ts`), because the sample frame reads its `sh*` values and its state (`shWho`, `shOrgs`, `shRead`, the panel state, the popup fields) from the board's own `ShellLogic` instance (`app/sample/office.tsx`, `sampleFrameInput`). That is the exit condition's second part in the A50b brief: while any framed board needs the instance, the shell logic stays.

It does not import `_shell.logic.ts`. `screen.tsx` loads it with the glob it already has for every board's logic and passes it in (`sampleSettings(shell)`), so no scanned app file reaches the generated shell logic (`design-leftovers` walks imports; a static import would have pulled the file into its scan). The tests pass the module the same way.

## The oracle

The host browser is Chromium 158 and the goldens are 153, so pixels were not judged here. Step 0 captured the rendered body HTML (scripts, styles and links removed, whitespace collapsed) of the 31 cases of `-g settings` on main, with the pane strip's `scrollLeft`, `scrollY`, the page height, the focused element, every input's value, the address, the title and the page errors. Two captures on main were byte-equal. The comparison was run after every change.

| Check | Result |
|---|---|
| The 31 cases (28 `settings-*` and `role-settings-*`, 3 `popup-p08-settings*` on the Dashboard) | **31 of 31 identical** to main |
| Whether the oracle sees a change | Changing one word of a row's note ("later." to "later!") made `settings-paperwork-1440x900` differ by the 2 lines holding it, and the other 30 stayed identical; reverted |
| Pixels in the pinned image | Not run here. CI's pixel gate judges the 31 pictures |

By case: settings-1440x900, settings-390x844, settings-pm-1440x900, settings-gabe-1440x900, settings-eli-390x844, settings-gc-390x844, settings-documents-first-use-1440x900, settings-rates-loading-1440x900, settings-rates-unavailable-1440x900, settings-rates-offline-390x844, settings-roles, -rates, -paperwork, -documents, -payments, -data, -sources, -website, -ready, -lists, -notices, -storm, -words, -profile (1440x900), settings-profile-390x844, role-settings-gabe-390x844, role-settings-eli-1440x900, role-settings-gc-1440x900, popup-p08-settings, popup-p08-settings-gabe, popup-p08-settings-gc: each identical.

## The three piles

1. **Live page behind the design (decided in B3a, 2026-12-10, still decided):** the Pricebook link and "Default" word on the five rate rows, "Rule, no value", "no code" on the ID-less rows, the counsel and CPA answer rows, "Central (fixed)", the Logo row, the Booking contact's empty note, the three legal rows only the live page has. The sample draws the design's words; each is a per-row or per-row-of-Company patch in `overlay()`, so the live page is unchanged.
2. **Recorded decisions as data inputs of `values.ts`:** the Roles matrix, the Payments state, the rate groups, the Time zone row and the other seats' pane list are the five inputs A50a built. B3b adds **none**: it passes the design's matrix (`layout.roles`), its cap state (`layout.payments`), its groups (`layout.groups`) and its pane list (`layout.panes`, `layout.mine`, `layout.backupSection: false`) through them. Their unit tests are A50a's (`tests/unit/settings-values.test.ts`).
3. **Design-only state, laid over inside `app/sample/`:** the Website pane (and its nav item), the Your access pane, the question lists, the retire reasons and work types, the licences beyond the two numbers, the storm alert, the device alerts, the role notice, the licence expiry line, the Words pane's order and places, the Notifications matrix (four roles), the Data sources lines, the profile's phone, email and password, the sheets (set a value, detail, role change, word, licence, answer, list, Spanish version) and the ten `has*` gates, switched on. 66 of the 149 keys `settingsValues()` returns differ in the final bag on some pane, and 15 keys are added that the builder does not return (the set sheet and the detail: `pgD`, `pgS`, `pgF`, `pgIn`, `pgErr`, `pgBad`, `pgMsg`, `pgHold`, `pgSetSave`, `pgStaleReload`, `pgFile`; the licence and answer sheets: `pgFileIn`, `pgLicSave`, `pgAnsSave`; the device alert line: `pgAlertText`). `pgGroups`, `pgCo`, `pgMx`, `pgRowsA` and `pgRowsB` are patched row by row or cell by cell, not replaced; only the lists the builder leaves empty (Documents' wording rows, Storm's rows) are made.

## Checks

Measured 2026-12-10 on this branch (host Chromium 158).

| Check | Result |
|---|---|
| `npm run typecheck` | Passed |
| `npm test` | 225 files (224 passed, 1 skipped); 3,995 tests passed, 5 skipped, 1 to do |
| `npm run port:check` | Passed: 131 generated files match a fresh port |
| `npm run words:check` | Passed: 4,796 keys in each language |
| e2e `a49-settings`, `a50-settings`, `a50b-language-switch`, `a50b-notices`, `a50b-settings-live` | 6 passed (the live page is unchanged: no generated file changed) |
| Canvas checks, `-g Settings` | 9 passed, 2 skipped (the outside detector); 62 presses, 28 popups, 466 strings read, the same counts as on main before the change |
| `design-leftovers`, `client-bundle`, `port-isolation`, `sample-env` | Passed with no new pin. The drafted files hold none of the forbidden words: the owner's name comes from the registry (`person("owner").name`), not a typed "Carson DeYoung", and no text ends `notifications` before a quote |
| `client-bundle`'s `holdsBack` rule against `app/sample/` | It reads the production build (`build/client`), where no sample file can land (its sentinel test says so); the settings list's "holds" text is the registry's `holds` field, not the server's `holdsBack`, and no new file holds either string |
| `npm run secrets:check` | Passed: 2,090 files checked, no credentials found |
| Pixel gate in the pinned image | Not run here |

## Not done

- The per-case pictures at 0 different pixels are CI's to judge (pinned image). `npm run sample:smoke` did not finish on the host: its first seven checks passed, including Settings' `#set-NOTICE` link and Back, then the harness's browser closed (two tries, the same place); the 798-link run is CI's.
- What no check here exercises: the canvas checks at depth top press the controls on the Company pane and open the shell's popups, and no check opens a Settings sheet (set a value, detail, role change, word, licence, answer, list, Spanish version) or presses a control on another pane. The oracle covers each case's first view and the popup cases' steps only. The handlers behind those sheets were written again from the retired logic, with their text moved into `settings-design.ts` and the state kept under the same names; `tests/unit/sample-settings-client.test.ts` checks the value check and the way a value reads, nothing else of them. They are unproved against the retired logic.
- **What the overlay replaces wholesale, so the sample does not draw it through `values.ts`.** The overlay (`overlay()` and `overlayMore()` in `settings-client.ts`) assigns these keys of `settingsValues()`'s result with values it builds itself, not from the live value of the key: the has* gates (hasAlertSettings, hasDefaultLeadPerson, hasDeviceAlerts, hasEffectiveFrom, hasLicenceExpiry, hasLicenceNotRequired, hasQuestionLists, hasRetireNote, hasRoleNotices, hasSpanishVersions, hasStormRows) switched on; pgMe, pgLangOpts, pgAlertsHere, pgMyNoticesLine, pgMyNotices; for a seat that is not the Owner pgSub, pgAcc, pgAdded, pgAddedNone, pgMeName, pgMeRole, pgRevMine; pgRp, pgRpApply, pgVa, pgGrantLine; pgRules, pgSign, pgSignLine, pgHolX, pgHolLabel, pgHolToggle, pgHol; pgMfgOpts, pgWv, pgWvS, pgWvSave; pgCapDis, pgCapOn, pgCapLine, pgCapToggle; the Data sources keys (pgSrcRows, pgSrcP, pgSrcC, pgSrcU, pgSrcFile, pgSrcErr, pgSrcOff); the Getting ready keys (pgLic, pgQc, pgQcN, pgQa, pgQaN, pgFld, pgFerr, pgFbad, pgLicS, pgAnsS, pgFileIn); the Lists keys (pgLists, pgLsS, pgListSave, pgLeadOpts); pgNx; the Storm and map data keys (pgCredits, pgAlertNow, pgAlertVal, pgAlertBad, pgAlertErr, pgAlertIn, pgAlertSave, pgHailOpts, pgHailLine); the Words keys (pgWq, pgWch, pgWchToggle, pgWqIn, pgWcount, pgWnone, pgWnoneLine, pgWmore, pgWmoreGo, pgWmoreLabel, pgWrows, pgWS, pgWordSave, pgWH); and the panel state (pgAsOf, pgOffLine, pgOffLineRev, pgRReady, pgRLoading, pgRUnavailable, pgRetry). Where the design draws something the live page does not (four roles, the design's own word order and places, three lists, four licences, the sample's lines), that is why. The keys it patches from the live value are pgNav, pgCo, pgGroups and pgRowsA/pgRowsB (row by row, with pgHasA/pgHasB recomputed; Documents' second list and Storm's first are built from the same rows), pgIs, pgMx and pgRevRows (cell by cell), and pgWyChange (wrapped); shSetCount and shSetWhoSets are deleted (the shell draws the settings count itself). The sheets' keys (`pgD`, `pgS`, `pgF`, `pgIn`, `pgErr`, `pgBad`, `pgMsg`, `pgHold`, `pgSetSave`, `pgStaleReload`, `pgFile`, `pgLicSave`, `pgAnsSave`) are not in `values.ts` at all. The list is from running the overlay with a recording `Proxy` on its result over the Owner's panes and the Project manager's and General contractor's; the Website pane adds `pgPaneName` and `pgCounter`. On those keys the sample proves the board, not `values.ts`; only the rows of the lists above are the live builder's. Whether any becomes a `values.ts` input is the coordinator's call.
- **The rate rows' custom prices and proposals are the sample's own facts.** `custom.<ID>` and `proposed.<ID>`, written by the Pricebook board's logic (`Pricebook.logic.ts`), are read in `settings-client.ts`: `rates.custom` of the input lists the rows that carry one and `lineOf()` gives such a line `source: "custom"` with its value, and `row()` writes the Custom status, the value and the Custom or Proposed line as the retired logic did. The row's own `canRestore`, `restore` and history are `values.ts`'s and the board draws none of them. `tests/unit/sample-settings-client.test.ts` covers it.
- **The warranty save follows `values.ts`, not the retired logic.** The labor-warranty save's check, its error message ("Enter 1 to 99 years.") and the focus after a bad value are `values.ts`'s save (`pgWySave`), the live behaviour, not the retired logic's message and focus; the sample adds only the focus on the field after Change and the saved toast's words (the design's). No picture shows either.

## Exit lines
No rev 17 exit line is touched.
