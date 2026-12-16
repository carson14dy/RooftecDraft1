# Open items

The list the app plan keeps in 4.1. Carson's decision of 2026-11-25 ("Pin now, build app", the thirty-eighth round) pinned the design in `design/canvas/v1/` after the second pass of 2026-11-25, without the canvas sweep I1. The gaps that pass left open are listed below, one line per gap: the pinned design file, the region, what the pin lacks, and the task that builds that screen. That task closes the gap in the real screen and removes its line ("Screen done", 4.1). A51 waits for the list to be empty.

## Canvas gaps of the pin

Quote versions after v2 (row D1 of the second pass):

- `Document.dc.html`, contract preview: before acceptance it prints quote version 2 when a later version is the approved one; it must print the accepted version, else the latest approved one, with that version's lines and total. Fixed by A32.
- `Customer-Link.dc.html`, contract preview (the copied document block): prints quote version 2 when a later version is the approved one, as in the document viewer. Fixed by A38.
- `Field-Sales.dc.html`, contract preview (the copied document block): prints quote version 2 when a later version is the approved one, as in the document viewer. Fixed by A40.
- `Project-Agreement.dc.html`, practice-copy list: "Extras: not set" stays when the named version has an extra line and is not yet accepted. Fixed by A33.
- `Artboard-brj7.dc.html`, Sales row under "Sent for approval": says "Quote v2" when a later version was the one approved. Fixed by A26.
- `Tools.dc.html`, inbox row for the quote approval: says "Pitch add-on set." when the add-on has no amount. Fixed by A23.

Customers and the merged record (rows D2 and E1):

- `TeamHub-Customers.dc.html`, Customers list and Mine pill: after a merge the list keeps the merged-away record, and for the General contractor Mine drops the kept one; the list must follow the merge, as Index does. Fixed by A45.
- `TeamHub.dc.html`, Customers list (the copied customer panel): keeps the merged-away record after a merge. Fixed by A45.
- `CustomerDrawer.dc.html`, Switch list (the copied customer panel): keeps the merged-away record after a merge. Fixed by A45.
- `_Shell.dc.html`, header search: a merged customer gives two hits, or a link to the merged-away record; it must give the kept record once. Fixed by A20b.

Pricebook rates (row D3):

- `Pricebook.dc.html`, rate save: a rate of 0 is taken (the server already refuses it, `server/settings.ts`). Fixed by A43.
- `Pricebook.dc.html`, rate save: a rate keeps 3 decimals, so the paper's lines do not multiply out (the server already keeps two places). Fixed by A43.

Money documents (row C2):

- `Index.dc.html`, Documents rows: "No contract yet" on an executed contract. Fixed by A47.
- `Document.dc.html`, invoice made on a job with no contract in the sample registry: prints "Due: not set", "contract version not recorded" and "Original contract price unknown". Fixed by A32.
- `Customer-Link.dc.html`, invoice page: Pay now shows on an invoice that asks $0.00. Fixed by A38.

The 12-step track on a cancelled job (row C3):

- `_Shell.dc.html`, project frame track: no "Blocked" word; a cancelled job reads "Materials · Blocked" on Agreement and Overview and "Later" or "Next blocked for good" on the other tabs. Fixed by A17.

Spanish (row C5; the shell and shared sheets are full Spanish by D100, so English here is a gap):

- Re-check, 2026-12-13 (A39a is merged: pull requests 63 and 66). These lines describe states of the design's sample. On real code they are drawn by live code that has Spanish rows: for example "Handed - awaiting confirmation" is `app.handed-awaiting-confirmation`, the Close labels read "Cerrar configuración" through the `Close {1}` row, and "It was sent earlier", "Consent:", "Hand-overs on record", "Mark sent now" and "Record the time" have rows. The English left is in the design's sample logic (`app/ui/legacy/_shell.logic.ts` and three other `*.logic.ts` files), which only the sample build loads (`app/sample/screen.tsx`): "Do not contact: … Nothing goes to this customer.", "Handed <time>, awaiting confirmation", "It was handed over earlier" (a design page, `Survey2-Quote`) and "File the website request…". A screen task that puts one of these states on real data writes its sentence whole as an `app.` row. Not every line below was traced one by one ([note](../changes/2026-12-13-A39a-2-recheck.md)).

- `_Shell.dc.html`, paper hand-over record line: English in Español. Fixed by A39a.
- `_Shell.dc.html`, Send sheet consent line: English in Español. Fixed by A39a.
- `_Shell.dc.html`, New lead sheet next action for a website request: English in Español. Fixed by A39a.
- `_Shell.dc.html`, Hand-off sheet checks, email channel: English in Español. Fixed by A39a.
- `_Shell.dc.html`, Send sheet stop lines for a customer marked Do not contact: English in Español. Fixed by A39a.
- `_Shell.dc.html`, Move to step sheet evidence line: English in Español. Fixed by A39a.
- `_Shell.dc.html`, "It was sent earlier" and "It was handed over earlier" lines: English in Español. Fixed by A39a.
- `_Shell.dc.html`, Export result lines: English in Español. Fixed by A39a.
- `_Shell.dc.html`, Waste sheet with a typed decimal comma: English in Español. Fixed by A39a.
- `_Shell.dc.html`, Help popover with single-key shortcuts switched off: English in Español. Fixed by A39a.
- `_Shell.dc.html`, building drawer history after Do not knock with a reason: English in Español. Fixed by A39a.
- `_Shell.dc.html`, camera sheet toast: English in Español. Fixed by A39a.
- `_Shell.dc.html`, delivery check-in with one line lowered: English in Español. Fixed by A39a.
- `_Shell.dc.html`, Website popover site list: English in Español. Fixed by A39a.
- `_Shell.dc.html`, punch sheet: English in Español. Fixed by A39a.
- `_Shell.dc.html`, busy label: English in Español. Fixed by A39a.
- `_Shell.dc.html`, Close label of a sheet whose title has no word row: reads "Cerrar" plus the English title. Fixed by A39a.
- `_Shell.dc.html`, project frame due line with a typed due: keeps the English label. Fixed by A39a.
- `_Shell.dc.html`, Overview Activity document rows after a made invoice and credit memo: English in Español. Fixed by A39a.
- `_Shell.dc.html`, Materials line-events popup on a job with no quantities: English in Español. Fixed by A39a.

Hand-over after access ends (row C6):

- `Project-Closeout.dc.html`, hand-over chain: after a chain of hand-overs the page still names a person whose access ended. Fixed by A37.
- `_Shell.dc.html`, punch item and callback defaults: a new punch item and a callback default to the General contractor after his access ended. Fixed by A37 and A46.

Sending and dates (row C7):

- `Tools.dc.html`, send state: a failed or only handed-over send reads "handed over". Fixed by A23.
- `Tools.dc.html`, Activity: a quote handed over on paper gets no Activity row. Fixed by A23.

Beside the rows, found on 2026-11-23 and 2026-11-24 (row E6):

- `_Shell.dc.html`, map pins: Enter or Space on a focused pin never presses it. Fixed by A41.
- `Maps.dc.html`, empty text under the size tile: blames the kinds when the size tile hid the day. Fixed by A41.

Found by A6 (2026-11-29), porting the kit:

- `_Shell.dc.html`, kit map base (K17, the Aerial caption and the office pin): the caption types the flight date ("Aerial photo flown September 19, 2023 (about 2 ft per pixel) …") and the office pin's label types "Office, Sioux Falls" in the markup, not as holes, so the map block that production code may import (`app/kit/MapBase.tsx`) carries both; the live map reads the flight date per place, can show a range, and names the company's own office. No production route draws the block yet. Fixed by A41.
- `_Shell.dc.html`, kit panel states after Retry (K2): the Retry button goes and focus falls to the page body; it belongs on the panel. Fixed by A27a.
- `_Shell.dc.html`, toast Undo pressed by keyboard (K13): focus falls to the page body; it belongs back where the undone action started. Fixed by A21.
- `Survey2-Project.dc.html`, house card 3D model sheet (P-34): the live Overview opens the model file in a new tab; the full-screen sheet and its own attach control are not built (A28, 2026-12-10). Fixed by A28.
- `Survey2-Project.dc.html`, photo viewer (P-32): a photo tile opens the original in a new tab; the viewer sheet is not built (A28, 2026-12-10). Fixed by A28.
- `Survey2-Project.dc.html`, Photos tab add control: uploading photos from this page is not built (a browser file has no capture time, and the photo flow has two store paths), so a plain line stands in (A28, 2026-12-10). Fixed by A28.
- `Survey2-Project.dc.html`, lien line (P-70): the CLK-9 chip leads to Settings; the explanation sheet is not built (A28, 2026-12-10). Fixed by A28.
- `Survey2-Project.dc.html`, frame accountable person (P-26): the person picker is not built (A28, 2026-12-10). Fixed by A28.
- `Survey2-Project.dc.html`, job file rows for funding, product line and sales language: no table stores them yet, so the rows are left out live (A28, 2026-12-10). Fixed by A29, A34 and A35.
- `_Shell.dc.html`, kit send sheet, evidence sheet, next number and track (K7, K8, K14 and the project frame): the ported rules take input the sample data never has as the design takes it. The contact mask leaves a phone written without dashes ("6055550139", "+1 605 555 0139", "605.555.0139") or with an extension, and an email with no name before the @, whole; the link's last day accepts a past date ("Nov 1, 2020") and one that does not exist ("Feb 31"); the file check accepts a name that does not match its type (`virus.exe` sent as a PDF) and an empty file, shown as "1 KB"; the counter gives "P-1001" from a value it could not read; the track calls the first step "Next" for a step not in its list. The real rules mask by digits, check the date is real and ahead, refuse an empty file, and start no counter without a read value. Fixed by A13, A28, A31a, A31b, A32, A33 and A34.
- `_Shell.dc.html`, kit sheet while its create is busy (K5, New task): Esc or Close pressed in the busy time after Add asks "Discard what you typed?", and then the create completes anyway and closes the question and the sheet (the task added once); a sheet ignores Esc and Close while its create is busy. Fixed by A20c.

Found by A7a (2026-11-29), checking Dashboard, Reports and Settings against the pinned design (not a canvas gap: no design change is asked, the question is Carson's):

- The Settings page's `#set-<ID>` ring (every "Open in Settings" link of a setting chip, and the Getting ready links): the design's logic (`pgRingGo`) scrolls the ringed row to the middle of the window 60 ms after it mounts and focuses its button, but the row draws after both passes (687 to 813 ms after the page opens, measured in the pinned image on `#set-LAB-4` at 1440), so the pinned design's page stays at the top with no focus on the row. The sample build draws the row sooner (634 to 766 ms), scrolls to 640 px and focuses it. No reference picture covers it, because the ring clears itself 2 seconds after the page opens, so a picture would depend on timing. Settled 2026-11-29 (Carson): keep the scroll to the row; the difference stays known and is not pictured. Open question 4 in `docs/tasks/A7a.md`.

The sample figures of the pin (app plan 1.3, rule 2). The pin puts a sample figure in place of every supplier price, and the sample note and label of `sample-figures.json` (`pricebookNotes`) in place of the Pricebook's prices note and capture label (`PRICEBOOK.entered` and `PRICEBOOK.captured`, in the shared sample block). Words in the pages' own logic and markup that call a price a store listing stay as the canvas has them, and they are not true of the sample figures:

- `Pricebook.dc.html`, price source label and price history: a default price reads "Store web listing · Sample price", "store web listing · the default" and "before mail-in rebates and tax", which names a store listing the sample figures do not come from. Fixed by A43.
- `Pricebook.dc.html`, the notes "Sample price" and "sample figures for the design": the canvas gate's word list allows them on every page it crawls (`tests/e2e/canvas-gate/words.txt`, list [A], the `sample` line), a gate relaxation made in A7c without a dated line from Carson; A43 (its screen part, A43b) deletes the `| Sample price|sample figures for the design` allowance when it replaces the words. Fixed by A43.
- `_Shell.dc.html`, map tool buttons (Layers, Locate me, Street, Aerial, zoom): Enter or Space on a focused tool button never presses it, because the map's key handler (`kitMapKey` on `#kit-map`, app/sample/kit.ts) calls `preventDefault` for any target; mouse clicks work. A41 acts on the keys only when `e.target === e.currentTarget` and adds a keyboard check to the canvas suite; A7c keeps the design's behaviour. Fixed by A41.
- `Project-Measure.dc.html`, takeoff prices note: "Unit prices come from the stores’ online listings, captured Nov 15, before mail-in rebates and tax." is not true of the sample figures. Fixed by A30.
- `Tools.dc.html`, price check notice: its next step reads "Prices stay as captured from the stores’ online listings on Nov 15.", which is not true of the sample figures. Fixed by A20a.

## Known design faults from before A1a

The app plan's "Before A1a can start", item 5, gave the canvas build six faults the port survey found in the design files, to be fixed in the design. Each was checked against the pinned files on 2026-11-25. One is gone: the house card, the 3D model sheet and the website figures have their first-use states ("No model yet.", "No photos yet.", "No website is connected."). One has moved: the shell template and the Dashboard no longer use `--warn`, and two other boards do. The faults still in the pinned files, one line each. A2 (2026-11-26) closed three in the real app and removed their lines: the app declares `--warn` from `DESIGN.md` (`app/styles/tokens-added.css`), and the breakpoints follow the design files' own styles, recorded with `DESIGN.md`'s three in `docs/design/tokens.json` ([record](../tasks/A2.md)):

- `Artboard-brj7.dc.html`, schedule appointment tooltip: built from four values in one title attribute (stage, span, title and sub-line), so it shows nothing. Fixed by A25b.
- `Survey2-Crew.dc.html`, profile menu: the page carries its own older copy (Settings, the language, offline help and Sign out), not the shell template's profile menu. Fixed by A39.
- `Survey2-Crew.dc.html`, header logo: the logo image is not in the pinned folder (no pinned board carries its images, which the design tool serves), and the crew phone's logo file was missing from the design files before the pin; it comes from Carson. Fixed by A8b.

## Other items

- Canvas build tools: the second pass left five faults in the canvas build tools (stale four-view check logs on 42 of 84 runs, two guide lines, two pop routes in the checker, stray check servers). The canvas is not edited again after the pin, so none of them reaches the app.
- Questions for Carson: the second pass recorded 74 points where the design draws one answer and Carson may want another (quote versions, the merged customer, cancelled jobs, hand-overs after access ends, payment states on the homeowner page, permission switches). The drawn state runs meanwhile, and none of them holds a screen back. They are listed below.
- Found by A24 (2026-12-09), the SignIn board: the lockout after five failed tries is held back. It needs a per-account failed-sign-in counter on the server (a table, so a migration, the house pattern and the export and restore check). Meanwhile Better Auth's default per-IP limit applies in production only, and the board shows its "limited" text when the server answers 429. Fixed by owner 9 (2026-12-14, pull request 268, migration 270): see "Owner 9: sign-in lockout" below.
- Found by A24 (2026-12-09), the SignIn board: the public sign-in page shows the subtitle "DeYoung Contracting · Sioux Falls" and "Carson DeYoung · Owner · (712) 230-4608" (the old invite and access-ended states), typed in the design and kept as drawn (app/ui/generated/SignIn.tsx). The company name and the support contact should come from the company's settings. For Carson to decide; the A24 follow-up builds it.
- Found by A24 (2026-12-09), the SignIn board: after "Password saved. Opening the Dashboard…" the page goes to /sign-in, because setting a password does not sign the person in, while the board's wording promises the Dashboard. For Carson to decide whether set-password should sign the person in.

## A28 (2026-12-10, the project frame and the Overview)

- Job documents have no server-side write on the S3 store (`server/blob/s3.ts` refuses `commitPartial`), so Add file fails while `PHOTO_BUCKET` is set. Pre-existing since A10; the model file uses the photo upload link instead. Owner: the first deploy on the go-live stack (A54) or a job-documents follow-up.
  **Fixed by owner 8 (2026-12-15):** the blob store has a whole-file `put` on both adapters; job files, the model file sent in the POST and Roof Layer Studio files use it, so they upload and download on the S3 store as on disk ([change note](../changes/2026-12-15-owner8-blob-store.md)). Closed.
- The nightly backup copies photo rows only (`ops/backup/backup.sh`), so job documents and model files are in the export but not in the nightly backup. Pre-existing for job documents. Owner: a backup follow-up before real customer records (exit line B1.6).
  **Fixed by owner 8 (2026-12-15):** the nightly backup mirrors every stored original (job files and crew papers, model files with ended ones, Roof Layer Studio files) beside the photos, and the restore drill checks each against its SHA-256 (`FILES VERIFIED`) ([change note](../changes/2026-12-15-owner8-backup-files.md)). Closed.
- The project frame draws all eight tabs for every role, as the pinned design does (`_shell.logic.ts`, `hide = []`). For the General contractor, Sales and the Project manager, Payments leads to a page that refuses them. Question for Carson: hide a tab whose access is "none", or keep the design's tabs and let each page show its permission panel?
- `Survey2-Project.dc.html`, draft-reply panel stale alert: the design types "Carson changed this at 10:09 am" in the markup (never drawn live; the live alert names the person and time from the 409). Fixed by A44a.

## A30 (2026-12-10, the Measure tab)

- The Measure tab's held controls, each listed until its write exists:
  - structure-level scope;
  - hips in the "Ridge and hip" row (it records the ridge only);
  - edges and counts of a second structure (the sheet has no structure picker);
  - the section note (no server column);
  - the footprint correction in "Correct a value" (it points to the section's Edit sheet);
  - the Owner's waste button (the P-72 sheet lives in the shell template and belongs to A35).
  Owner: an A30 follow-up.
- The new sheets cannot mark a first typed report total as including waste. The old screen could. A correction keeps the flag the first record had. Question for Carson: add the checkbox to the add-section sheet? Recommended: yes, as an A30 follow-up.
  **Answered by Carson, 2026-12-10: "3. yes".** Built: "This total includes waste" on the add-section sheet for a first area typed from a report, sent as `includesWaste`. A dated deviation from the design, which has no such box. Closed.
- Sales and the Project manager may link inspection photos (Carson, 2026-12-10, item 2), but they hold no photo read, so the Measure tab cannot list the job's photos for them and draws no Add photo. It needs an engine change that lets a holder of `inspection.record` list the job's photos. Question for Carson.
  **Answered by Carson, 2026-12-10: "4. yes".** Built: `GET /api/projects/:id/photos` is open to the Project manager on every job and to Sales on a job they own (a list of words, no original, no upload); the overview answers `canListPhotos`. Closed.
- The old `/projects/:id/measurements` address has no redirect, so an old bookmark lands on "not found". Owner: an A30 follow-up if wanted.
  **Built by owner 11 (2026-12-15):** `/projects/:id/measurements` redirects to `/projects/:id/measure`, query kept, inside the office layout (`app/routes/old-measurements-redirect.tsx`, test `tests/unit/owner11-measurements-redirect.test.ts`). Carson, 2026-12-14: build with the recommended option; he may change it later (a plain redirect, not a "this page moved" notice). Closed.
- The role and first-use pictures for Measure (Gabe, Eli, Jaran, first use, at both sizes) need golden pictures from the pinned image. The parity test covers them key by key in the meantime. Owner: the coordinator.
- The lock card's per-section customer price is the section's direct-rate figure from the accepted version's snapshot, while the total is the version's stored total, so the rows need not sum to the total (PR 120).

## A35 (2026-12-10, the materials engine)

- Delivery notices (`material_delivery`) go to every member who manages Materials. Should they go only to the General contractor assigned to the job? This is for Carson.
- "Place order" (P-71) records the purchase with each line's price paid. Choosing the supplier and pickup or delivery inside the sheet needs an order-update path, because `material_order` is fixed when it is created. Screen part of A35.
- Carson: may the General contractor's delivery to the site write the lien delivery day? Recommendation: yes, only the day the event trigger writes for an event he recorded; a direct material-day entry stays Owner/Admin (A14.md:92).
- The canvas words item "fixed by A35" (`tests/e2e/canvas-gate/words.txt:110`) is deferred to the screen part.
- No test yet for a Project manager or Sales member with a stored Cost Read and no grant. They see the job's costs but not the permit fee (permissions.md, the Costs tab reading).
- Found by A35a (2026-12-10): the generated shell sheets chunk (`app/ui/generated/_shell/Sheets`) carries design sample text into production ("Thu Nov 12", "Carson DeYoung edited ...", "10:09 am"). The Move delivery sheet's date fields also carry the literal placeholder "Thu Nov 19" (`Sheets.tsx:1913`, :1918), shown live; the bag has no key for it. Same fix. Settings imports it statically and Materials loads it on demand when P-73, P-75 or P-76 opens. Materials' client-bundle sentinel test reads static imports only, so it does not see these strings. A re-pin of the shell template for those sheets is the fix; it belongs to the shell's owner, not A35.
  **Built by owner 11 (2026-12-15):** the shared `KIT:SHEETS` and `SHELL:KIT` blocks were re-pinned with holes (`kitPh`, `kitTx`, `kitStaleLine`), the live openers fill real values (`app/shell/kit-text.ts`), and the client-bundle test now reads every build file holding the sheets block, on-demand chunks included ([note](../changes/2026-12-15-owner11-no-sample-text.md)). Carson, 2026-12-14: build with the recommended option; he may change it later (today's date as the date placeholder; role sentences instead of the sample owner's name). Closed.
  Still open from the same sweep: `SHELL:HEADER` draws "As of 10:12 am" and "Back to Carson" as literals, and the day parsers' error hints name a sample day ("like Thu Nov 12") in `payments/save.ts`, `production/save.ts`, `permit-save.ts`, `co-save.ts` and `closeout/save.ts`. The page boards carry the same stale sentence ("… Carson DeYoung edited it at 10:09 am.") in their own blocks: Settings (`_pages/Settings.tsx:1568`), Reports (3) and Team Hub People (7); and the shell popups draw a sample booking card ("Tue Nov 17, 4:00 pm · booked online …", `_shell/Popups.tsx:107`). Each needs its board's re-pin. Owner: a later owner lane.
- Not built in A35a (2026-12-10): Place order for a change-order order's own line group (the fold rule promised it; the generated page has no key for a per-group button, so it needs a re-pin), and the "together" toggle of the Move delivery sheet (opened from Materials it is delivery-only; the body builder is tested). Both go to A35b or the next re-pin.
- Found by A35b engine (2026-12-10): may the General contractor file the `receipt`, `return_photo` and `delivery_photo` kinds? Today he cannot (`server/job-documents.ts:175`, migration 102), so his Confirm delivery has no file (A35a sent one as a `delivery_photo` and got 403), the Returns and receipt-photo controls are absent for him on the page, and his `returned` event is accepted only with a photo an Owner, Admin or Crew member filed. The Confirm sheet's file control is drawn by the generated frame for every role and needs a re-pin to disappear for him; the Record delivery sheet's optional photo has the same 403 for him (screen ticket).
- Found by A35b engine (2026-12-10): should a supplier invoice also count as the order's job cost? Recommendation: no automatic cover; a receipt (or a typed committed entry) is the order's cost, and invoices, credits and payments stay on the supplier ledger. A bought or invoiced order still needs a cost entry naming it (A11).
  **Carson, 2026-12-14: build with the recommended option; he may change it later.** The recommendation stands as built: no automatic cover; a receipt or a typed committed entry is the order's cost, and invoices, credits and payments stay on the supplier ledger. No change. Closed ([change note](../changes/2026-12-14-owner-open-decisions.md)).
- Unknown quantities on an executed job (A35a, 2026-12-10): an order's line quantities are fixed from the accepted quote version's frozen takeoff (`candidateLines` in `server/materials.ts`), which needs the waste factor QTY-3 (unset in `constants.md`), a pricebook product with its coverage for each line, and the measured edges and counts. The per-job waste entered in Measure (`project_waste`) is read by no quote and no order, and entering anything after execution changes no order line. A job's quantities can become known only through a new accepted version (a change order) made after Carson sets QTY-3 and the products exist. The page therefore links nowhere; each unknown row says its reason. (A12b, 2026-11-29)

- Change order, D2: any credit memo on the agreement refuses a change (`schedule_has_credits`), even a credit on the deposit or progress installment, which a change never touches. It fails closed. Narrowing it to credits on the final installment would make the refusal unreachable (a credit on the final needs a final invoice, and `final_invoiced` answers first) and would contradict FX10-c3's own wording ("a credit memo exists on the agreement"), so A12b left it as signed. Recommended: keep it until the CPA has reviewed billing; then narrow it in one task that edits FX10-c3 with Carson's dated sign-off. Until then the route for such a job is the adjustment invoice (question E8), which is not built.
  **Carson, 2026-12-14: build with the recommended option; he may change it later.** The recommendation stands as built: the refusal stays until the CPA has reviewed billing (fails closed, the more protective option). Still open for the CPA ([change note](../changes/2026-12-14-owner-open-decisions.md)).

## Questions for Carson from the second pass (the drawn state runs meanwhile)

Row D1:

- Typed final price with extra or discount lines: do the lines stay on paper? Drawn: quote and contract print the final price only, "Extras: not set"; Quote tab keeps the lines under the typed total.
  **Carson, 2026-12-14: build with the recommended option; he may change it later.** Kept as the engine already has it: a typed final price is the whole price, and extras are refused on it (`packages/domain/src/quote.ts:252`, PRC-4), so no extra line can sit under a typed total on the tab or on paper. Pinned by `packages/domain/test/quote.test.ts` ("PRC-11 and PRC-4"). Closed ([change note](../changes/2026-12-14-owner-open-decisions.md)).
- Pitch add-on typed as $0.00: refuse, or count as set? Drawn: stored "$0.00 per square · Custom"; Quote stays blocked, Total unknown.
  **Carson, 2026-12-14: build with the recommended option; he may change it later.** Refuse (the protective option, invariant 6). Already so on the real server: a custom price of 0 or 0.00 is refused (`server/settings.ts` MONEY), and a version's steep add-on of $0.00 is refused (`packages/domain/src/quote.ts:291`). Pinned by `tests/unit/a18-settings.test.ts` (PRC-3) and `packages/domain/test/quote.test.ts` (LAB-7 $0.00). The drawn "$0.00 · Custom" state cannot be stored. Closed ([change note](../changes/2026-12-14-owner-open-decisions.md)).
- Measure correction or rate change after v2 is approved: flag v2 out of date and ask for v3? Drawn: no flag.
  **Carson, 2026-12-14: build with the recommended option; he may change it later.** Built: flag it. A draft, approved or issued version that is not superseded reads `outOfDate` at read time when a section or structure was added, removed or measured again, a frozen price setting changed, or a pinned product changed since it was prepared (`quoteOutOfDate`, `packages/domain/src/quote-staleness.ts`); the version card says "Measurements or prices changed after version N was prepared. Prepare version N+1 to price the change." Advisory only: approval and acceptance are not blocked and no stored version changes (invariant 2). A change-order version compares against its own frozen settings. Closed ([change note](../changes/2026-12-14-owner-open-quote-out-of-date.md)).
- Versions after v2 on the sales phone, homeowner page and frame. Drawn: v3 has no customer copy; phone and homeowner page keep "Version 2".
- Measure tab scope buttons on an approved version: lock, or set the next version's scope? Drawn: one press changes v2's live map.
- A section added after v2 was prepared: joins draft v2 or waits for v3? Drawn: joins v2.

Row D2:

- D112.2 names P-1041 as Jaran's job. Registry: no crew, Gabe accountable. Drawn: Morgan Tate not in his list. Is P-1041 his?
- a customer's bare name on a job tab for Jaran, job not his (Agreement P-1039 Signers; next action "Get Morgan Tate's answer on quote v2"). Drawn: shown.
- ACCESS "no sent document" for the General contractor vs delta 6 (K8 log read only on own jobs). Drawn: document rows on own jobs, no message row. Which wins? (same as C7 point 2)
- `#customer=<record not his>` gives Jaran no notice; opens his first customer or the team chat. Drawn.
- Jaran can assign himself on a job with no crew (Production "Assign crew…"); the customer joins his list. Owner only, or Owner or Jaran? Drawn: both.
- a permission the Owner adds for Jaran. a. "Customer records: Full": list stays own jobs (9). All 18? b. "New lead, calls, visits: Full": New lead sheet lists all 18 customers. Follow his own-jobs list?

Row D3:

- Allen's proposal reads "Waiting for approval."; a Sales proposal reads "Waiting for Carson or an Admin." on Pricebook (D63). One wording, or two?

Row D4:

- after the mortgage company releases the check, before it settles. Drawn: "Released by the mortgage company: nothing to pay now. It counts once it clears · $6,480.00". (same as C2 point 1)
- a hold on part of an installment ($3,000.00 of $6,480.00). Drawn: no Pay now for the other $3,480.00, "Amount due now: $0.00".
- progress invoice hand-over while the payment is held. Drawn: Send by email and text stay on; the reminder is held back.

Row D5:

- invoice made before the cancellation: reminder stays drafted, "Hand over in person…" still lists the invoice and reminder. (same as C2 point 5)
- pay link sent before the cancellation: withdrawn, or may the customer still pay? Drawn: record line stays; with the pay-page tweak the cancelled job takes a payment.
- blocker lists on a cancelled job still say "Deposit not invoiced".

Row D6:

- assign lists offer Allen and Carson while not on file, no warning. Warn, block or leave?
- Owner can add "Canvass · Full" for Jaran; the gate refuses him and he has no license row, so he can never be on file. Bar the permission, or give a row? (same family as E2 point 1)

Row C1:

- job past Leads with no first contact (P-1001 after a move; P-1041, P-1036, P-1039): does the first answered call stamp it? Drawn: only a call at the Leads step.
- does a replied text or in-person talk count as first contact? Drawn: P-1046 timer stops on Answered, Replied or Talked; other leads on an answered call only.

Row C2:

- homeowner page after release, before settle (see D4).
- homeowner page for a part-paid or credited installment. Drawn: "Paid · $6,480.00" when $6,230.00 paid and $250.00 credited.
- homeowner page after a pay-page payment clears or fails. Drawn: stays "payment pending".
- receipt of a payment later reversed or refunded. Drawn: stays listed, "it has cleared".
- payment reminder on a cancelled job. Drawn: draft stays.
- a visit cancelled in Tools Calendar. Drawn: only the calendar entry is struck.
- invoice on an installment already paid in full. Drawn: allowed, "$0.00 due now".
- cancelled job after its refund is recorded. Drawn: "Deposit · Invoiced, not paid", Outstanding $8,436.00, "Refund owed $0.00".
- an installment credited in full with nothing paid. Drawn: "Invoiced, not paid", "$0.00 due now", reminder stays. What does it read?

Row C3:

- Settings "Open" on a Spanish paper when the agreement is stored in English. Drawn: Spanish text under "Stored", same fingerprint.
- a cancellation notice sent after both windows. Drawn: saved as "Cancelled by the customer". Is a late notice a cancellation?
  **Carson, 2026-12-14: build with the recommended option; he may change it later.** Kept as built (the more protective option for the customer, and the lane leaves cancellation rights exactly as they are): the route records any written cancellation on an executed agreement (`server/agreements.ts:1664`), and the agreement read shows for each window whether the notice was sent within it (`timeliness`, computed at read). Whether a late notice should be refused is for counsel; still open for Carson and counsel ([change note](../changes/2026-12-14-owner-open-decisions.md)).
  **Carson, 2026-12-15: "2. research what other companies would do".** Built with what contractors do (FTC Cooling-Off Rule, 16 CFR 429; SDCL 37-24-51): a notice sent inside a window counts even if it arrives later (the sent or postmark date controls), so it stays a cancellation exactly as today; a notice sent after every window that can be shown to have ended is recorded as a "late cancellation request", the agreement stays executed, and the Owner releases the customer (the agreement is cancelled, with any documented costs he keeps recorded) or holds to the contract, all in history. Proven late only when both stored windows are known and missed, the postmark is readable, the notice of the right to cancel was given (oral notice before execution and every acknowledgment), and, on a job whose storm notice is required, the Owner records that the insurer gave no denial in the 72 hours before it was sent (SDCL 37-24-51's second trigger, which the app does not store). Anything else stays a cancellation. **LAWYER: confirm with counsel** ([change note](../changes/2026-12-15-owner6-late-cancellation.md)).
- Sales language changed after prepare, before execute. Void and prepare again? Drawn: no prompt.
- P-1036, P-1032 (windows ended): a notice mailed in the window that arrives later has no place; Pipeline menu still lists "Cancel on the Agreement tab".
- next-action words on a cancelled job (P-1039 keeps "Review the reply draft").
- who moves a cancelled job to Lost & Dead. Agreement card: Owner only. Pipeline: Gabe and Allen too.
- reason on a cancelled job in Lost & Dead reads "not recorded". Should it be the cancellation?
- may a cancelled job move forward? Step sheet lets the Owner pick Materials to Paid.
- homeowner page agreement-1041 after a cancellation still reads "How to accept", "Signing".
- "Record e-records consent" stays on cancelled P-1041.

Row C4:

- "Cancelled" on screens beside "CANCELED" in the federal notice text on paper. One spelling, or both?
- approval, review and hand-over stamps: full name and date first, like "Recorded <date> by Carson DeYoung"? Drawn: short name, own shapes.
- older stored versions keep their date shape ("Dec 13", "Nov 30, 2026"). One shape there too? It changes stored paper text on P-1039.

Row C5:

- values the app fills in for a Spanish reader stay English ("Sat Nov 14, 9:15 am", "today"). Should a field show and take Spanish day and month names?

Row C6:

- after a hand-over, which fields move to the taker? Drawn: accountable, strips, tasks, visits, booking type, territories stay the removed person's.
- a review request already handed to Eli's phone, then Eli removed. Keep, void, or redraft for the taker?
- Jaran's crew record after his access ends: still assignable?
- a removed person's own screen: "Access ended" on every page, or at sign-in only?
- Team Hub after a removal: direct chat keeps its message box; he stays in "Sales team". Read only?
- small houses labelled "3D model of <address>" on Pipeline rows and Dashboard cards (D19, D90 name P-34 and the house card). Keep?
- People list for Gabe, Jaran, Allen reads "4 people" over 5 rows; no mark on the removed row. Who may see whose access ended?
- a removed canvasser's peddler license: keep on show, or drop?

Row C7:

- balance word on a cancelled job ("Outstanding" for Gabe and Allen, "Not paid" for Jaran).
- sent-document facts for Jaran (see D2).
- blocker words for Sales and the Project manager ("Deposit not invoiced", "Final not invoiced").
- may Sales send an inspection report on their own job? Drawn: no Send for Gabe though the record says he sent it.

Row E1:

- phone Customers list length: at 390 the open customer sits under All 18. Recommended: keep "All" as the start pill, give the phone list its own scroll box.

Row E2:

- Jaran with "Maps, Full" or "Canvass, Full" added: does D113.2 still hide Do not knock? Recommended: hide only while he cannot record door results.
- for Jaran the hidden doors sit under no tile (209 of 212 counted) and read blank. Recommended: keep as drawn.
- a typed note that names the status ("do not knock sign by the gate") shows in his History. Recommended: leave.

Row E3:

- crew phone day (Wed Nov 18) is drawn with change order v3 applied; with Apply off the office cannot reach it. Keep, or redraw on contract v2?
- (2026-12-16: Apply is on behind the warning, see the Gates 2 section below; the Upload and the homeowner page are unchanged.) D113.10 names Apply only. "Upload the signed form…" and the homeowner "Your change order" page stay on a practice copy. Off too?
- "until a real change order is allowed" has no switch. Who allows it, where recorded?

Row E4:

- "I agree" (e-records consent) on the homeowner page through View as: Gabe, Allen, Jaran can press it. Owner view only?
- installment status words for Gabe and Jaran on the pay card ("Paid", "Due now", "Pending"). Keep, or the balance word alone?
- permission switches and the papers: papers follow the role, not the "Customer amounts" switch. Should a switch open or close papers? (same family as E5)

Row E5:

- Jaran with "Customer amounts" added: Agreement tab prints him Deposit, Progress, Final. Suggested: never for Jaran.
- "Customer amounts" off for Sales or the Project manager: Agreement and Production hide amounts; Payments schedule card and contract paper still print them. Suggested: one switch for every page.
- Overview Activity row "Payment schedule entered: …" is Owner only. Suggested: keep.

Row E6:

- under "1 in or more" Nov 13 keeps its 2 size-unknown points (day passes on its largest).
- a day the tile takes off the map stays off after "Any size". Come back by itself?
- at 1.75 the Nov 13 panel keeps the watched-address line, rings and "Select buildings near this day's reports" with 0 hail points. Hide them too?

A15 review round 2:

- Sales' and the Project manager's property writes (location, roof history and its sources) stay refused. The table gives them Maps "do", but the property edit screens with their source lines are A41 (`property.tsx` stays until A41). Moved from "until A15" to A41. What runs meanwhile: the Owner, an Admin and the General contractor's rights as before; the control is refused for one plain reason.

A29 (2026-12-10):

- The screen part of A29 is deferred: `app/pages/project/lead/`, the New lead sheet, Log a call, retiring `project-new.tsx` and `NewLeadForm.tsx`, and the test that the page is read-only for Jaran. It waits for A27a and A28 and the screen pattern.
- DUP-2, the duplicate warning while typing: the existing rule (`packages/domain/src/leads.ts`) warns when the lead is saved; the warning as the address or phone is typed comes with the New lead sheet.
- "Lead from" reaches the Owner and an Admin only; whether the Project manager or Sales see it waits for the screen.
- A Sales person changing the sales language on his own jobs (plan, sixteenth round) is not built (Owner first, 2026-12-09).
- A Sales person may answer consent when creating a lead; only the Owner or an Admin changes it afterward. Carson may widen this.
- A language change on a retired job stays allowed, like the job's other edits.
- Spanish paperwork for a job whose sales language is Spanish comes with A32 and A33.
- The job's `mayText` is true when any contact on the job may be texted; sending allows only the owner, signer and payer. The screen task shows it per person. The agreement send form's `consent` field now means "may contact" (consent and no stop or opt-out); the screen task names it.
- Question for Carson (2026-12-10): should typed text on a job (call notes, outcome notes, the visit confirm note, language-change notes, the next action, lead source and class reasons, the retirement reason) be hidden from the General contractor, and on which jobs (not assigned to him / all)? The design hides contact details and calls on a job not his (gcLock); the plan (line 271, row 282) gives him read on leads, calls and visits. If yes, it is built across GET /projects/:id, GET /projects, GET /pipeline and GET /properties/:id at once.

A43 (2026-12-09):

- A43b, the Pricebook screen (`app/pages/pricebook/`, the preview sheet, the word changes, removing the legacy logic, and the four Pricebook lines above marked "Fixed by A43"): built on `claude/a43-pricebook-screen` on 2026-12-12 (PR #170; see "A43 screen (2026-12-12)"). Its "screen done" is not measured on the production page and not met (item 6 there): the row stays open. Deferred on 2026-12-09 (coordinator) until then.
- Sales and the customer base rates PRC-1 and PRC-2: two readings. A18 refuses Sales; plan 1.4c (plan:413, :1779, :2309, W23 :1946) lets Sales propose a change that the Owner or an Admin accepts. The proposal flow is parked on branch `claude/a43-sales-proposals` (Owner first, 2026-12-09); A18's refusal stands. Carson decides.
- "Restore the default" on a supplier price: no signed default exists (plan:399), so restore clears the price to unknown and keeps its history. Carson may name a default.
- The emergency tarp standing price (N18-9): an Owner/Admin record only, never used in pricing.
- LAB-5: plan 1.4c lets a custom price fill it, but the engine throws on a custom LAB-5 (`packages/domain/src/settings.ts`, `CUSTOM_PRICE_IDS`) and A18's route cannot store one, so the import refuses LAB-5 rows.
- The General contractor adds no product and does not work the Suppliers tab in full, which plan 1.4c gives him; held back until A43b.
- The General contractor's price writes cannot be taken away while keeping his Pricebook read: only storing None removes them, and that removes the read too.
- `GET /pricebook/costs` (A15) checks `purchase.read` only, so a General contractor whose Pricebook is stored None still reads supplier prices there; the database (`can_read_supplier_prices`) ignores stored levels by design.

- A32: `docs/spec/permissions.md` names no rule for the certificate, the warranty and the cancellation notice for Sales, the Project manager and Crew, so the document list refuses them for now (`server/document-rows.ts`, `HELD_BACK_*`); their own download routes still follow `closeout.read` and `agreement.read`, which those roles hold. Carson decides who opens them. The General contractor's direct `/job-documents/:id` route still serves a supplier receipt that the list hides from him.

## A31a (engine, 2026-12-10)

- The quote screen (`app/pages/project/quote/`) waits for A28; the Approve sheet will read `changedPrices` from `GET /quote-versions/:id`.
- Sales hand-over of an approved version and the crew's read of quote versions are not built or tested here (Owner-first).
- Supplier prices are not on the changed-price list: the pricebook is the company list, so a version's supplier price is its own default (A31a lane's reading, 2026-12-10). Carson may want a supplier price that differs from a signed or standing value listed instead.
- Known limit: a company-list or custom-price write that commits while a version is being prepared can be in the version's snapshot but not in its as-of defaults (read by time), so a line may show as changed with no origin. A constants.md version change after preparation also moves an old version's defaults (only the company list and custom prices are read as of preparation).
- Free text on the changed-price list: an extra's description and a section's name are shown where amounts are withheld. Nothing puts an amount there, but a preparer who types a dollar figure into an extra's description would show it (A31a review, 2026-12-10). Screen free text for dollar figures only if Carson wants it.
- The company list (`setting_value`) holds only PRC-3, PRC-6, PRC-7 and PRC-8 today. None of them is a default the changed-price list compares: its "PRC-8" line is the per-job overhead override, compared with the version's own frozen overhead (PRC-5), and the company-list PRC-8 (the override's maximum) is not a default of it. So a list value never shows as a default yet; the as-of reader is in place for when one does.

## A31b (engine, 2026-12-10)

- The quote screen parts (compare, withdraw, signed copy, the valid-until field on the Approve sheet) wait for A28 and the A31a screen. Question 4's "while price-hold days is unset, the Approve step asks for it" is the screen's: the engine still accepts an approval with no date while hold days is unset.
- A signed copy can be attached by "the member who handed the version over", but today only the Owner or an Admin records a hand-over with `handed_by` (a hand-over needs `delivery.send`, Owner/Admin; an in-person delivery sets no `handed_by`), so Sales and the Project manager cannot attach one yet. Tied to the A31a item on Sales hand-over.
- A withdrawal uses up its version number; the design says "version N is a draft again". Carson may prefer the same number reopened.
- A typed valid-until has no upper bound (CLK-11 unset).
- Compare has no discount or warranty rows: the stored customer view holds neither.
- Sales "submit for approval with a note" and "withdraw the request" (design D54) are not modelled: preparing is submitting today.
- Compare shows a General contractor and Sales on another rep's job the section names, extras descriptions and work-not-included lines (no amounts), which the detail's customer preview hides; like A31a's free-text item, a dollar figure typed into such text would show. Hide the text too if Carson wants it.
- CLK-10's title in `docs/spec/constants.md` reads "Price-hold days (equal to `valid_until`)"; since A31b the approver can type another date, so it is only the default. Carson may want the title reworded (not edited here).
- Found by A35b screen (2026-12-10): the supplier-costs route keeps no reference or note, but the design's PG-COST sheet draws a Reference field and the credit a note. The page refuses typed text there ("not kept yet") instead of dropping it. Needs an engine field (a migration) or a re-pin that removes the fields. Also: the receipt photo's camera button opens the file picker (no live camera sheet), and a receipt is not linked to its photo (`jobDocumentId` is not sent).

## A31a screen (2026-12-10)

- E2: Sales and the Project manager cannot hand over an approved quote version from their own phone yet (plan A31a's test line): migration 059 lets only the Owner or an Admin move a version to `issued`, and `/deliveries/:id/handoff` and `/outcome` use `delivery.send`. Needs a migration number outside 050–059; the page keeps the control for the Owner and an Admin.
- The Owner's "Adjustments" on the prepare sheet (discount lines, the excise line, overhead override, back-solve), the warranty choice and a per-version "leave a section off" have no engine behind them and are off live.
- 13 pattern texts ("Total {1}", "{1}: {2}" and the like) stay English in Spanish: the words check bans loose pattern rows.
- The P-31 popup only opens and closes in the end-to-end test (the seeded job has no contact); a 409 during approve is covered by a source-level test only.

## A34a (engine, 2026-12-10)

- "Send by email" and "Send by text" on an invoice, a receipt and a credit memo are built in A34 (server, 2026-12-10): the payments read carries a `send` entry on a paper only when the send may be used (Owner/Admin; the channel's consent, e-records consent, no stop, no opt-out; not a Spanish sale; an invoice not yet settled), and a send is a delivery whose handoff makes the paper's link and opens the sender's own app. The payments screen places the controls. The in-person hand-over the engine already records stays.
- Unsigned payment-reminder constants (A34a, 2026-12-10): the cadence of 7, 21 and 45 days after the due point, the cap of three and the send hours of 8 a.m. to 8 p.m. Central (draft D21; question 57) have no line in `docs/spec/constants.md`. The engine reports the next reminder day as "not set", makes no draft by itself, and nothing caps hand-drafted reminders meanwhile. Carson signs them as constants. (Calls and texts generally run 8 a.m. to 9 p.m., D11: a different rule, no conflict.) A34 hours (D11, plan 1.4e): no constant is signed for the 8 a.m. to 9 p.m. hand-over window, so "Send by text" checks no hour meanwhile; Carson signs the hours as a constant.
- Hand-over hours (A38a, 2026-12-10; D11): the 8 a.m. to 9 p.m. window for a text or an email handed over to a customer has no line in `docs/spec/constants.md` and is not built: a delivery by SMS or email may be handed off at any hour. Unsigned and unbuilt; Carson signs the constant, then a later task adds the check to the handoff.
- Storm refund constant (A33a, 2026-12-10): the storm-job refund period of SDCL 37-24-51 has no line in `docs/spec/constants.md`, so the storm refund target reads "not set" and only the provisional tenth-business-day date shows. Carson signs the constant.
- A34b keeps the two invoice sentences that offer a pay link out of the papers (they never print; A34b, 2026-12-13) ("Pay now (bank or card) through the pay link" and its mortgage-company twin) until A38b switches the payment service on.
- (A31a screen) The word key `app.returned` is shared by the Quote page's status pill and A35's materials count tile; its Spanish is main's "Devueltas", so a single returned quote version reads "Devueltas". A separate key would give "Devuelta".
- (A31a screen) `a27b-pipeline.spec.ts` and `a28-project.spec.ts` forbid the design's sample time "10:12" and fail when the run crosses 10:12 am on the live clock (seen 2026-12-10); the check should use a fixed clock or a time the clock cannot print.
- (A31a screen) On A28's frame the Estimator now sees all eight job tabs, Payments included, because the design draws every tab for every role (A28's open question on hiding tabs a role cannot open); `design-cream-7` records it.
- (A31a screen) `t12-quote-api`'s 8-way concurrent approval and 20-way prepare tests failed once each under local load (500s), on main's code as well as this branch; they passed on rerun. Not isolated.

## A34d1 Payments tab (2026-12-12)

For Carson, from the Payments page (`app/pages/project/payments/`):

- Claim details (insurer, claim number, deductible, payer, date of loss, adjuster) need a table and Carson's yes on the fields; the card is held hidden until then.
- The reminder cadence (7, 21 and 45 days, three at most) is unsigned, so the next reminder day reads "not set". The reminder sheet (PG-69) stays closed until the cadence is signed and there is a route for the reminder text and for skipping a reminder.
- The refund sheet sends `reference: null`: the design has no field for the server's refund reference. Add the field to the design if Carson wants it kept.
- The Commission card's "Open Costs" link goes to the Materials tab (`/projects/:id/materials`) because no Costs address exists yet; give it one and re-point the link.
- The Waiting card's Resume is built (A34d2) as a page-owned button, "Try the waiting entries again" (`POST /api/inbound-events/:id/apply`, as the old screen did). The open item is only the design key: a Resume control on the generated Waiting row, which would replace the page-owned one.
- The hand-over rows' follow-ups (Mark sent now, It was sent earlier, Mark failed, Revoke the link) are page-owned (A34d2 review round 1), in a panel under the list, because the generated hand-over row has only Approve and Mark handed. A design key for them would move them into the row.
- Approve on the Owner's Commission card is never enabled on this page; where the Owner approves commission (People page, `server/commission.ts`, `commission.manage`) was not checked by this task.

## A34d2 Payments switch (2026-12-12)

Design keys the Payments page lacks (docs/tasks/A34d2.md): the payer contact on the Record-payment sheet (sent null; receipt drafts go to the signers), the refund reference (sent null), the old "Manual ledger: no card or bank provider ($0)" note, and quote and measurement links on the pre-agreement card. The ledger row has no link key (the receipt is named in the row's text and opened from the Documents card); a design key for it lets the page draw the link.

Page-owned controls the design does not draw (each needs a design key or region to move into the generated page; Fixed by A34d2's follow-up design task):
- The send link-day form ("Send by email" and "Send by text" first ask the day the link stops): needs a design key/region; Fixed by a design task for the Payments send form.
- The links panel (the sms: and mailto: links, shown once): needs a design key/region; Fixed by the same task.
- The "Hand again" boxes on the send form: needs a design key/region; Fixed by the same task.
- Resume ("Try the waiting entries again") on the Waiting card: needs a design key/region; Fixed by a design task for the Waiting row.
- The delivery follow-ups panel (Mark sent now, It was sent earlier, Mark failed, Revoke the link): needs a design key/region; Fixed by a design task for the hand-over row.
- "Hand off" on a queued electronic hand-over: needs a design key/region on the hand-over row; Fixed by the same task as the follow-ups.

For Carson, or a later server task: a queued hand-over that the server refuses at hand-off (409: `version_accepted`, the Spanish papers (`spanish_papers_not_built` for money papers; `spanish_wording_not_lawyer_approved` for an agreement or its reminder since A33b3, including a hand-over queued before the job switched to Spanish), `unsafe_recipient`; `server/deliveries.ts`) stays queued and has no way to be closed. It needs a server cancel route (and a button for it).

## A29 screen (2026-12-10)

Held controls (drawn by the design, not live), each waiting on the item named:

- **P-20 Book a visit, Reschedule and Cancel the visit:** the sheet needs the visit kind (G9). The writes exist in `app/pages/project/lead/writes.ts`.
- **G4 speed to lead, G6 changing the lead source after create, G7 editing a contact, G8 logging a text or email or an inbound contact (Log a call offers Call only), G9 visit kind and outcomes, G10 an area-only lead, "Sent by" and the storm day, G11 Keep separate and lifting an opt-out:** engine items held in the brief.
- **Text and Email send:** the buttons show the consent state; sending waits for the kit's MSG sender.
- **Offline New lead:** held. The sheet says it needs a connection.
- **`NewLeadForm.tsx` kept until A41 (coordinator, 2026-12-10):** `app/routes/map.tsx` is the maps lane's file and the only importer, so the plan's "retires `NewLeadForm.tsx`" is deferred. Its `NewProjectForm` export is unused. When A41 moves the map to the office layout, it hands off to `/pipeline?new=lead&lat=…&lng=…&building=…` and the component and its styles are deleted.
- **A pin-only lead has no sheet but the old map's (coordinator, 2026-12-10):** the retired `/projects/new` page could create a lead from a typed latitude and longitude with no address, and from a saved Property picked by id. P-15's pin controls (Use a pin, Use where I am) are held (G10), so when the address search finds nothing the office cannot make such a lead from the new sheet. The remaining path is the old map's New lead form (`app/components/NewLeadForm.tsx`, kept until A41), which creates a pin-only lead. A41 hands it off to `/pipeline?new=lead&lat=…&lng=…`, which P-15 prefills as a pin. A saved Property is reached by its address.
- **No redirect from `/projects/new`:** it now meets `projects/:id` and shows the job-not-found panel.

Questions for Carson:

1. **Sales lead writes.** May Sales log calls, book and change visits and record outcomes on their own jobs? Today they cannot: those writes need `project.manage`, and Sales get no level from the Pipeline "own" cell (`packages/domain/src/access.ts`), so Gabe and Eli read the Lead page with the read-only banner. The design draws Sales as "own" on Pipeline and "do" on Leads, and plan 1.4 says "Sales create leads". Recommended: yes, on their own jobs only (sold or accountable), by the same own-job rule A15 uses for quotes. It widens a role, so it waits for his answer.
   **Answered by Carson, 2026-12-10: "1. yes".** Built: the six routes (calls, visits and their confirm, arrived, cancel and reschedule, outcomes) take Sales on a job they sold or are accountable for; `may.logCall` and `may.bookVisit` follow; the General contractor stays refused. Closed. See docs/changes/2026-12-10-carson-answers-a29-a30.md.
2. **Typed text for the General contractor.** Call notes are typed sentences, and plan row 299 keeps typed threads from him because they can carry an amount; plan row 282 and main today let him read the lead. The engine did not withhold them (G1 dropped). Should the General contractor read call notes on a job that is not his? Recommended: no.
   **Answered by Carson, 2026-12-10: "2.no, he can read it if he wants but cant change some stuff".** So the General contractor keeps reading call notes and typed text; his lead writes stay refused. No code change. Closed.

Pre-existing, another lane's file (not changed): `app/routes/pipeline.tsx` reads the office outlet context as a `Bag` (`useOutletContext<Bag>()`), while `app/routes/_office.tsx` passes `{ bag, m, ...openers }`. The Pipeline therefore reads the context object, not the frame bag, for its shell values.

## A48a (engine, 2026-12-12)

- **Part 2 (pilot records):** built on `claude/a48a-part2` with migration 170 (block 170–179, coordinator 2026-12-12); see "A48a part 2 (engine, 2026-12-12)".
- **Review results (Carson):** built from the design's sheet (A48a part 2): five figures (photo durability, restore drill, export, unaided field use, teach-back), passed or not passed; Carson confirms the list.
  **Carson, 2026-12-14: build with the recommended option; he may change it later.** The five figures stand as built (`REVIEW_FIGURES`, `packages/domain/src/reports.ts`). No change. Closed ([change note](../changes/2026-12-14-owner-open-decisions.md)).
- **A General contractor with a stored Payments Read (Carson):** sees receivables for every job, not only assigned ones, as the payments read does.
- **Accrual CPA export (Carson and the CPA):** invoices as receivables and the deposit liability are not built; the export is a cash ledger.
  **Carson, 2026-12-14: build with the recommended option; he may change it later.** Not built, and listed: an accrual basis needs the CPA's rules (when a deposit stops being a liability, how a credit memo and a change order move a receivable), and a basis invented without them could misstate a filing. The cash ledger stays (the more protective option). Open for Carson and the CPA ([change note](../changes/2026-12-14-owner-open-decisions.md)).
  **Carson, 2026-12-15: "3. yes": build it.** Built with standard accrual rules as the recommended defaults, each a named choice the CPA can change (`ACCRUAL_RULES`, AC-1 to AC-12, `packages/domain/src/accrual.ts`): Reports offers Cash (unchanged) or Accrual beside the same From and To; the accrual CSV gives each row's change to revenue, receivables, customer-deposit liability, payables, expense and cash, and each job's closing balances. Open for the CPA: every rule ([change note](../changes/2026-12-15-owner6-accrual-export.md)).
- **Receivable per installment (Carson):** the report shows each invoiced installment's own unpaid balance. `ledgerSummary.receivable` is cumulative, so the two differ when a later installment is paid before an earlier invoiced one (final paid, deposit unpaid: the report shows the deposit owed, the ledger 0).
- **A34b:** PR 153 (A34c, 2026-12-12) changed no ledger, payment server or migration file, so the invoice marker R1 reads (a `payment_document` of kind `invoice`) is unchanged. A34b (2026-12-13) leaves R1 unchanged too: invoices stay `payment_document` kind `invoice`, and R1 is revisited only if a later task changes that.
- **Margin's excise line (CPA):** MNY-4 says profit is reported net of the excise; COM-6 says the excise does not come off before the commission's profit. The margin report follows MNY-4.
- **Overhead in margin (Carson):** the report takes overhead (PRC-5 % of direct cost) off the margin as the brief reads it; `realizedMargin` (`packages/domain/src/costs.ts:151`) and the plan's test name only the excise. With MNY-4 set and PRC-5 unset the report stays unknown where `realizedMargin` would give a figure.
  **Carson, 2026-12-14: build with the recommended option; he may change it later.** Kept: the margin report takes overhead off (the lower, more protective figure) and stays unknown while PRC-5 is unset (invariant 6). Closed ([change note](../changes/2026-12-14-owner-open-decisions.md)).
- **Excise base (CPA):** the margin's excise is the MNY-4 rate times the contract; the setting's `includeInBase` is not read yet.
- **A16a whole-route sweep time (coordinator):** `tests/integration/a15-sweeps.test.ts:681` ran 13.1 s in CI on this branch (integration shard, head `ec3c9577`), well under its 30 s limit; in this sandbox it timed out at 30 s on this branch and ran 30,009 ms on main. It grows with every route; a slow runner would trip it first.
- **W8 count reports (coordinator):** built on `claude/a48a-w8-counts` (2026-12-12), except door counts (A42); the text below is the state before it. the plan register maps W8 (quotes accepted of quotes approved per person and per source, retired jobs by reason, unpaid invoices by age, door counts per person; counts only, no dollars by a name, no ranking, no location) to A48a, A48b and A42. A48a part 1 built only unpaid invoices by age. The other count routes need no migration and could be a separate engine PR; until then the Reports board keeps their sections off.
- **Bad-ledger catch is wide (engine lane):** `receivableOf` (`server/reports.ts`) turns a RangeError or TypeError from one agreement's ledger into "ledger cannot be read" for that row; a code bug that throws a TypeError would read the same way rather than failing loudly.

## A32 screen (2026-12-12)

Open items (for Carson unless noted):

1. **Constant IDs on stored agreements and execution records:** their terms lines print constant IDs, e.g. "(CLK-11)", against the "no constant ID on a customer document" rule. Fixing it needs a template change that moves stored fingerprints, and golden values need Carson's sign-off. The A32 test names those two kinds and fails if another kind gains an ID.
2. **Certificates and warranties for Sales, the Project manager and Crew:** the engine holds them back (`heldBack`), while the design lets Sales and the Project manager open them. The screen followed the engine.
3. **The viewer is narrower than the old per-kind routes for the Project manager and Sales** on permit, insurance-paper and "other" job files (the W34 rule, asked on top of the photo right). The cells are named in `OLD_ROUTE_DIFFERS`.
4. **Send by email and Send by text:** drawn, held until the send sheet (P-31) exists.
5. **The paper region does not match the design's drawn blocks** (headings, tables, totals). The paper shows the stored file's own lines (coordinator decision a, 2026-12-12). "Screen done for every document kind" is not met.
6. **The General contractor's certificate and warranty show the customer's own name and the job address,** as the old route did. This is the customer's name, not an owner of record.
7. **Local only:** `tests/integration/a28-job-files.test.ts`, "round-trips the name…", fails in this container identically on main (an en-dash file name, 400). Not caused by A32; CI is the record.

## A43 screen (2026-12-12)

Open items (for Carson unless noted):

1. **A43b split (2026-12-13): mostly stale, now split.** The routes `GET`, `POST` and `PATCH /suppliers` already existed (`server/materials.ts:1282-1349`), and the Hidden conditions tab (PRC-10 chips and the tarp standing price) was live. Suppliers are done (PR 203, see "A43b (2026-12-13)"). Hidden-condition values wait for C14 and PRC-10 (Carson). The General contractor's add-product stays parked (`server/authorize.ts:201`, Owner first).
2. **A restored supplier price reads "unknown"** until Carson names defaults (plan:399).
3. **The parked Sales proposal flow** for PRC-1 and PRC-2 (`claude/a43-sales-proposals`), as in the A43 list above.
   Skipped by the owner-open lane, 2026-12-14: the proposal flow serves Sales only (Carson, 2026-12-14: no work that serves only other roles). The Owner sets PRC-1 and PRC-2 directly in the Pricebook. Still parked ([change note](../changes/2026-12-14-owner-open-decisions.md)).
4. **LAB-5 is refused by the import** (the engine throws on a custom LAB-5; see the A43 list above).
5. **`GET /pricebook/costs` checks `purchase.read` only** (existing item, A43 list above).
6. **Screen done is not measured and not met.** The pixel gate renders the sample build (`tests/visual/playwright.config.ts` starts `scripts/sample.mjs`), so its Pricebook cases prove only that the re-pin kept the sample board; the production page is checked by the parity test against the legacy logic. Suppliers and hidden conditions are held, the pack words read "pieces" (the design says "10 ft pieces") and the Recipe "Ordered" column is blank on the price book. The A43 plan row stays open.
7. **Rate set, rate restore and the standing price take no server key:** a retry after a lost reply there can append a second row (the product writes are keyed and recorded once).

## A48b (screen, 2026-12-12)

- **No link reaches `/reports` (coordinator, Carson):** the pinned sidebar has no Reports item and the Dashboard's Reports links are off (`pgReportsOn: false`, `app/pages/dashboard/bag.ts`); the page opens by address.
- **Sections off:** door counts (A42), the W8 counts now draw (PR 171), the paperwork fix log, the baseline and the review results now draw (PR 187), coverage, draft against measured and the other W1 speed measures. "Screen done", `REWRITTEN` and the legacy delete wait for them.
- **Receivables columns:** only a job's receivable draws; contract, invoiced, collected, pending, held and remaining-not-invoiced need a per-job engine answer.
- **Records export in parts:** only part 1 downloads from this page, as from Settings.
- **CPA export controls:** the design's sheet has a period and a basis; the page has From and To dates (A48a dropped the basis).
- **Sales on Reports (Carson):** the design draws a Sales board, plan :302 says the permission panel; a stored Reports Read gives the design's Sales board, no level gives the panel.
- **Sample header line before hydration:** the board's sample date line is in the server HTML until hydration hides it, as on Tools and Customers.
- **Reports Read and the timers:** the design's Sales board draws the person's own first replies; there is no per-person timer answer, so the section reads "Owner only" on a Reports Read.

## A48a W8 (engine, 2026-12-12)

- **An approved but unsigned quote (Carson):** in the sources report it is a lead; a job needs an executed agreement.
- **Ended members' names (Carson):** a member who has left but sold a counted job is listed by name to the Owner and an Admin; no rule settles it.
- **Seller at approval (Carson):** the by-person row is the job's seller now; no history of `sold_by` is kept.
- **Door counts per person (A42):** the fourth W8 count stays with the maps lane.
- **The Reports board (screen):** its quotes, retired and sources parts draw these routes since PR 171; in the sources row `leads` is every lead received (jobs among them are not drawn).
- **Reports W8 parts (A48b follow-up, 2026-12-12):** a source link opens the Index jobs tab, which lists open jobs only, so it can show fewer rows than the source's lead count (every lead received); the per-part failure lines draw below the board, not under their part; the counts read all time until the board has a period control.

- **Reports pilot records (A48b follow-up, 2026-12-12, engine lane, for Carson to overrule):** no control withdraws a fix line (`POST /api/pilot/fixes/withdraw` is built; the design draws no control on a log row, so none is built); the fix sheet lists the company\'s open jobs (`GET /api/projects`, retired jobs are not offered) and reads the chosen job\'s documents (`GET /api/projects/:id/documents`, kept to the signed kinds), so a job with no signed paper says so after it is chosen, not before; the review figures read with the server\'s labels ("Photo durability", "Restore drill" and so on), not the design\'s ("Photo wipe check"); the review sheet\'s day is typed as YYYY-MM-DD (today by default), the server\'s format; the server\'s 400 messages show as the server words them, in English; a fix row (words, day, minutes, who) is typed text and stays in English in Español (it is `data-sh-nw`; its day does not translate); a review result's value reads "Passed, checked by who, day", not the design's "Passed · who · day" (the rows for typed text need 10 fixed letters, `words-screens`); the sheets do not ask before an unsaved close (the popup\'s dirty mark is not set).

## A48a part 2 (engine, 2026-12-12)

- **Review figures (Carson):** confirm the five exit-review figures and "passed / not passed" (the design's sheet).
- **Baseline needs all five numbers (Carson):** as the design's sheet does; a measure not taken would be typed as 0.
- **Certificate and warranty (Carson):** a fix line names the job's quote, agreement, change order, cancellation notice or execution record; whether the certificate and the warranty count is open.
  **Carson, 2026-12-14: build with the recommended option; he may change it later.** Built: the completion certificate and the warranty count (`SIGNED_DOCUMENT_KINDS`, `packages/domain/src/reports.ts`), so a fix line may name them and the Reports fix sheet offers them. Closed ([change note](../changes/2026-12-14-owner-open-fix-kinds.md)).
- **Voided versions (Carson):** a voided quote or change-order version is not on the job's document list, so a fix against it is refused; a voided agreement's paper is listed, so a fix against it is taken. The rule follows the list.
- **Purge (Carson):** a job with a fix line can never be deleted for good, as a job with a cost entry cannot.
  **Carson, 2026-12-14: build with the recommended option; he may change it later.** Kept: `paperwork_fix` is append-only (migration 170's triggers), so a purge could not remove the line without erasing an exit-review record; the Owner retires such a job instead. Closed ([change note](../changes/2026-12-14-owner-open-decisions.md)).
- **The Reports board (screen):** the fix log, the baseline and the review results draw and write since PR 187.
- **Both systems (Carson):** the spec keeps the fix log "in both systems" (`docs/spec/c-asphalt.md:199`); the table holds fixes to Rooftec-signed documents only, and the paper system's fixes are the baseline's count.
- **Typed results (Carson):** the spec says the report is "never typed" (`docs/spec/c-asphalt.md:206`); the review results are typed by the Owner or an Admin, the restore drill and export among them, although the app stores those events (backup runs, exports).
- **A withdrawn fix line still blocks the purge (Carson):** a job whose only fix line was withdrawn still cannot be deleted for good.
  **Carson, 2026-12-14: build with the recommended option; he may change it later.** Kept, for the same reason: the line and its withdrawal are both append-only rows of the fix log. Closed ([change note](../changes/2026-12-14-owner-open-decisions.md)).
- **Board parts with no route (coordinator):** the W1 speed measures and draft against measured have routes (PR 197), and the board draws sections to approved PDF and draft against measured from them (PR 205, 2026-12-13). Still open: coverage (definition needed, Carson) and on-roof minutes (no stamp, Carson). A48a's "every report number from a tested route" waits for coverage and on-roof minutes.
- **Route-only timers (Carson):** approved to sent, approved to signed and capture to durable have routes but no board row, because the design draws no row for them (PR 205).
- **Photo durability row (Carson):** the Reports board has no row for photo durability; its pass mark is the wipe-before-backup test.
- **Coverage definition (Carson):** coverage still has no definition, so it stays off the board.
- **On-roof minutes stamp (Carson):** on-roof minutes have no stamp in the data.
- **Area units (coordinator):** the board shows areas in sq ft; the design's sample uses squares. Decide which unit the board uses.
- **Five-minute threshold (Carson):** the "Met" line for sections to approved PDF uses 5 minutes or less; the source of that figure is not recorded yet (unchecked). Carson to confirm.
- **Sections entered (Carson):** read as the last roof section created at or before the first approval; Carson can change it.

## A33b (A33b1, notices from the templates, 2026-12-12)

- **Company phone required (Carson):** preparing an agreement now needs the company phone (`company_phone` is "Never unknown" in the drafts; the old notice did not need it). Without it the Prepare screen warns "Company phone: not set" and the server refuses with `required_fields`. Carson confirms the refusal.
- **Counsel (A33b1):** the departures from the old notice are listed in `docs/tasks/A33b.md` ("For counsel"): blank dates at signing, bold at 11 pt, a copy pair per signer, values the template wording no longer prints, no property address, the email sentences, and the quote version in the PDF footer only.
- **Payee (Carson):** the contract's section 5 prints "Pay by check to {company display name}" while the contracting party is the LLC; A38a lists the same choice (A33b2).
- **Licence numbers (Carson):** an unset city or excise licence prints "not set" on the notice cover and footer (as the old notice did; the agreement is a practice copy then). Should they block preparation like the phone?
  Owner-open lane, 2026-12-14: not changed. Blocking preparation changes the agreement gate, which Carson's direction of 2026-12-14 keeps exactly as it is; the Agreement page lists "city licence not set" and "excise licence not set" among the practice-copy reasons (`practiceCopy`, `packages/domain/src/agreement-gate.ts:71`). Still open for Carson with counsel ([change note](../changes/2026-12-14-owner-open-decisions.md)).
  **Carson, 2026-12-15: "1. No": an unset licence number does not block preparing an agreement.** Closed. Preparing never refused on it (the route refuses only for the legal name, address and phone); the Owner now sees a plain warning for each unset number on the Prepare card ("Warning: the City contractor license number is not set. The contract and the notices print “not set” where it goes; you can still prepare the agreement."). Recommended option taken for what prints: "not set" (Spanish "sin definir") stays where the number goes, on the contract's S49 block and the notice's licence footer, as today: unknown is never blank or invented, and no template or stored document changes. The rest of the agreement gate is unchanged: both licences stay practice-copy reasons ([change note](../changes/2026-12-15-owner6-licence-warning.md)).
- **Wrong fix lines from the board (Carson):** the board has no withdraw control (the design draws none; `POST /api/pilot/fixes/withdraw` stands). After a lost reply the sheet says "Nothing was saved" although the server may have stored the line; a retry replays it safely, but an edit then sends a new key and can save a second line.
- **Job picker (coordinator):** the fix sheet offers the open jobs `GET /api/projects` lists; the server takes any job that is not deleted, so a fix on a retired job cannot be logged from the board.
- **Refusal wording (Carson):** a field refusal shows the server's English text, with internal names such as `checkedOn`, also in Español.
- **Settings Words pane (settings lane):** a search for "paper" no longer shows a paperwork row in the first 25 matches (the pane lists 25 sorted by key); the A50 test now searches by a paperwork row's wording.

## A34b (2026-12-13)

Open items from the payment papers (docs/tasks/A34b.md, PR 199). Carson decides; the build stays as recorded.

- **Company phone at receipt time (Carson):** a receipt made while the company has no phone prints "not set". Or should it refuse, as the agreement does (A33b1)?
  **Carson, 2026-12-14: build with the recommended option; he may change it later.** Kept: print "not set", never refuse. The receipt is made in the same transaction that records a settled payment (`receiptAfterApply`, `server/payment-documents.ts:580`), so a refusal would refuse the payment record itself; preparing the agreement already needs the phone (A33b1), so only a phone cleared afterwards reaches this case. Closed ([change note](../changes/2026-12-14-owner-open-decisions.md)).
  **Carson, 2026-12-15: "4. yes": he accepts that a receipt prints "not set" for a missing company phone rather than refusing.** Confirmed as built; nothing added ([change note](../changes/2026-12-15-owner6-licence-warning.md)).
- **Spanish money papers (Carson):** papers of record with "(pendiente de abogado)", or practice copies only. The Spanish link refusal (`refuseSpanishPapers`) stays until answered.
- **Text and email carrying the link (Carson):** for a Spanish paper, the text or email stays English plain text.
- **Unknown cancellation clock (Carson):** an unknown clock still prints "does not end your right to cancel".
  **Carson, 2026-12-14: build with the recommended option; he may change it later.** Kept: the protective wording, pinned by `tests/unit/a34b-payment-paper.test.ts`. Closed ([change note](../changes/2026-12-14-owner-open-decisions.md)).
- **Spanish fill words and date format (Carson):** who signs them off ("no definido", the date format).
- **Payment reminder and credit memo Part B (Carson):** both stay out of A34b.
- **Credit memo balance-before clamp (coordinator, NIT):** an earlier overpayment clamps to $0.00 in the balance before; `refundFollows` carries it. Left as is.
- **Invoice length (Carson):** the template invoice runs to two pages (the old line paper was one); the footer counts "page n of N".
- **Backstop case folding (coordinator, known limit):** the server's `/simulated/i` and PostgreSQL's `~*` can differ on non-ASCII case folding; an exotic spelling could still fail the database check. Not seen in practice.
- **Typed value matches the backstop (Carson):** a typed value that matches the backstop (the word "simulated", or a constant-ID-shaped string such as "LAB-12") prints "not set" on a paper of record in its place. The printed-text backstop in `server/payment-documents.ts` (`printWithoutInternalText`) and migration 171 keep it so; Carson decides whether a typed value should be allowed to print as typed.

## Owner-only mode (2026-12-14)

Carson, 2026-12-14: "for now lets just focus on making the app a private app for just me as the owner with the ability to access and do everything ... dont focus on other roles." The choices below were made for him under that direction; each is "Carson, 2026-12-14: build with the recommended option; he may change it later". Change note: [2026-12-14-owner-only.md](../changes/2026-12-14-owner-only.md).

1. **The mode is an environment flag, `ROOFTEC_OWNER_ONLY`, on unless set to `off`.** Carson, 2026-12-14: build with the recommended option; he may change it later. It is a deployment setting, not a rate, so it is a dated note in constants.md and not a line of the machine-readable block. Unset means on (fails closed). Test runtimes and the Playwright server set it off, so every role's tests keep running.
2. **Under the mode only the company's Owner signs in or keeps a session.** Carson, 2026-12-14: build with the recommended option; he may change it later. Any other member with the right password sees the existing "Access ended" view; an existing session of another member is answered 401 `owner_only`. View as keeps working for the Owner.
3. **Adding people and adding companies are refused under the mode; switching to a company where he is not the Owner is refused.** Carson, 2026-12-14: build with the recommended option; he may change it later. Changing or removing an existing member still works for the Owner. The multi-role code stays and returns when the flag is `off`.
4. **Recovery is a server command, `node server/cli.js reset-password --email …`, printing a one-time token valid 24 hours.** Carson, 2026-12-14: build with the recommended option; he may change it later. It is free (no email provider). A new token cancels earlier ones, and using it ends every session of that account (the more protective option).
5. **Open for Carson:** with adding people off, View as previews only members who already exist in the company. If none exist, View as has nobody to show.

## Owner two-factor sign-in (2026-12-14)

Change note: [2026-12-14-owner-two-factor.md](../changes/2026-12-14-owner-two-factor.md).

1. **Stronger Owner sign-in is an opt-in authenticator-app code with backup codes (Better Auth's built-in `twoFactor` plugin).** Carson, 2026-12-14: build with the recommended option; he may change it later. It is free: no SMS or email provider. It is opt-in, not required, because with one user a forced second step and a lost phone would lock him out; the server command `two-factor-off` is the way back.
2. **"Trust this device for 30 days" is offered and off by default.** Carson, 2026-12-14: build with the recommended option; he may change it later. The 30 days is Better Auth's default.
3. **Open for Carson:** whether to require the second step for the Owner, and which actions count as sensitive (permissions.md open item 2).
4. **Open for Carson:** the two new pages (`/sign-in/code`, `/account/two-factor`) are English only; no Spanish rows were added, and `words:check` does not require them.

## A43b (2026-12-13)

Open items (for Carson unless noted):

1. **Sales and Project manager without "Sees internal costs"** see no supplier list: the route refuses, while the design draws it for Sales (Carson).
2. **Which supplier is the West store** with the MAT-4 chip (Carson).
3. **A server rule for duplicate supplier names** (Carson). Today the duplicate check is client-side only, as Materials does.
4. **C14 and PRC-10 values** for the hidden conditions (Carson).
5. **Header on a suppliers-only view (coordinator):** a person who sees only suppliers sees "Import prices..." and "+ Add product" on the Suppliers tab, because the generated header shares `pgMayPrice`. Pressing them is refused. Not reachable after the hold (2026-12-13): only Owner and Admin hold `may.suppliers`, and both also hold import and add.
6. **A cost-granted Sales or Project manager (coordinator):** gets `purchase.read`, sees the list, and misses only the note line, which draws under `pgSales`.
7. **Words without word-file rows (coordinator):** "Close edit supplier", "Supplier saved: ..." and "Saving a supplier".
8. **The General contractor's add-product stays parked** (`server/authorize.ts:201`, Owner first).
9. **The A43 row stays open** on "screen done" (not measured on the production page).
10. **The General contractor's Suppliers tab is read-only (Carson):** `docs/spec/permissions.md:107` holds back his full Suppliers tab until Carson decides, so the book's `suppliers` verb needs `pricebook.manage` as well as `material.manage`, and he gets the list with no Add or Edit. The `/suppliers` routes and Project Materials' P-75 still let him add a supplier there, as before (unchanged by A43b). Carson decides whether he works the Pricebook's Suppliers tab in full. The spec's "held back until A43b" wording (`docs/spec/permissions.md:107`) now dangles; Carson decides, and the rule text is left as is.
11. **Generated line "Carson and Jaran add and edit suppliers." (coordinator):** `app/ui/generated/_pages/Pricebook.tsx:672`, drawn under `pgSales`, is slightly untrue while Jaran's Pricebook tab is read-only. It is a pinned design string, left.

## Owner-only build (Carson, 2026-12-14)

Carson, 2026-12-14: "for now lets just focus on making the app a private app for just me as the owner with the ability to access and do everything ... dont focus on other roles." Each choice below was made for him with the recommended option.

- Carson, 2026-12-14: build with the recommended option; he may change it later. The property page lives at `/properties/:id` as a plain page in the office frame (Maps "Open property", the building drawer and the header search lead there), not in the Maps board's "Saved property" panel, which draws no write controls ([change note](../changes/2026-12-14-owner-property-page.md)).
- Carson, 2026-12-14: build with the recommended option; he may change it later. The property page draws its controls for the Owner only; the Estimator's "may confirm roof history" grant has no button there (the server still accepts it).
- Carson, 2026-12-14: build with the recommended option; he may change it later. The old office map `/map` is retired; Sales' front door (`Field-Sales`, A40 parked) falls back to `/maps` ([change note](../changes/2026-12-14-owner-map-retire.md)).
- Carson, 2026-12-14: build with the recommended option; he may change it later. No territory rename or reassign control is built: the Canvass board draws none and reassigning serves other people. Saving and retiring a territory work on `/canvass`.
- Carson, 2026-12-14: build with the recommended option; he may change it later. The old crew panel's finer photo states (upload percent, "waiting for backup", "original missing on the server") are not rebuilt; crew is assigned on the Production tab and photos show on the job Overview with their stage and state.
- Question for Carson (2026-12-14): the aerial buttons on `/maps` are 32 px tall as the page draws them, under the 48 px touch floor the old map held.

## Owner reach: your name and password in Settings (2026-12-14)

1. **Name and password change.** Carson, 2026-12-14: build with the recommended option; he may change it later. Settings, Your profile, has "Your name" (Better Auth `update-user`, the account's `auth_user.name`, which the app shows) and "Change password" (Better Auth `change-password`: the current password required, the new one typed twice, 8 to 128 characters, every other sign-in of the person ended). Both stay refused while viewing as another role (`tests/integration/a16b-view-as.test.ts`).
2. **Phone and sign-in email change stay off (Carson):** an email change needs a verification email, which needs a mail service the app does not have at $0.
3. **A member of several companies (coordinator):** ending other sessions on a password change may give the new session the first company the person belongs to (`auth_first_company_id`); Carson has one company today.
4. **The name's limits are the page's only (coordinator):** the page refuses an empty name or one over 100 characters, but Better Auth's `update-user` keeps any name it is sent directly. A server-side check is a `databaseHooks.user.update.before` in `server/auth.ts`, left out of this step (the brief keeps `server/auth.ts` as it is).
5. **No audit row for a name or password change (Carson):** the auth tables have no audit trigger (`db/migrations/001_tenancy_auth_audit.sql:250-254`), so neither change is in `audit_event`; Better Auth sets only `updatedAt`. Adding one is a migration.

## Owner reach: links and the 404 page (2026-12-14)

Carson, 2026-12-14: "for now lets just focus on making the app a private app for just me as the owner with the ability to access and do everything ... dont focus on other roles." Choices made for him in this lane follow his standing rule ("just do recommended").

1. **The 404 page** (`docs/plan/a51-inventory.md` question 3). Carson, 2026-12-14: build with the recommended option; he may change it later. It is the plain status line "404 Not found" on the new base styles, with one sentence and a link back to the Dashboard (`app/routes/not-found.tsx`, outside every layout, so a signed-out visitor still gets 404). The design draws no 404 page; if it ever does, the page follows the design.
2. **Team Hub People and "Message team"** lead to the live Team Hub (`/team`, Customers) instead of the Planned page. Carson, 2026-12-14: build with the recommended option; he may change it later. The conversations (A44b) and People (A46) stay parked.
3. **Aerial** (the old sidebar and `/planned/aerial`) leads to Maps, where the aerial photo view is. Carson, 2026-12-14: build with the recommended option; he may change it later. The internal aerial draft panel (old-plan T16) has no task.
4. **"Open crew view"** on the old property page is not drawn for the Owner; the code stays. Carson, 2026-12-14: build with the recommended option; he may change it later.
5. **Still an old screen (coordinator):** `Field-Sales` (the sales phone, A40 parked) leads to `/map`, which the map lane owns. No live page the Owner opens draws a `Field-Sales` link today (only the Document page's Back, when it was opened from the sales phone).

## Owner reach: editing the lead's contact (2026-12-14)

1. **Lead contact editing.** Carson, 2026-12-14: build with the recommended option; he may change it later. On the Lead page the Owner edits the customer's name, phone and email (`POST /api/projects/:id/contact`); a missing phone or email can be added; a value cannot be cleared here. The more protective consent rule: a changed or added phone or email goes back to no consent for that channel in the same update, and the page says consent must be recorded again. Do-not-contact and opt-outs are untouched, and a delivery queued to the old value fails its pre-send recheck.
2. **The consent stamp after a reset (Carson):** migration 057's trigger cannot clear "who recorded it, when" from the app's role. After a reset the line reads "recorded by" the editor, now (when a yes was reset), or keeps the earlier stamp (when it was already no). Consent is "no" either way. Clearing the stamp needs a small trigger change (a migration), left for a lane that may add one.

## Owner reach: Pricebook Retire and the Document's Send (2026-12-14)

1. **The Document page's Send** (A32 decision 9 held it). Carson, 2026-12-14: build with the recommended option; he may change it later. Send by email / by text takes the Owner to the job tab whose send sheet already sends that kind through the delivery engine at $0 (his own mail or text app opens with the document's signed link, and the send is recorded): a quote to the Quote tab, an agreement to the Agreement tab, an invoice, receipt or credit memo to the Payments tab. The page builds no message and no link of its own. The tabs do not open their send sheet from the address, so Carson presses the tab's own Send once there.
2. **Completion certificate and warranty stay held (coordinator, then Carson):** the engine accepts them (`completion_certificate`, `warranty`), but no screen sends them: the Closeout tab has no send, and a sheet on the Document page needs the agreement and the signer's contact points, which that page does not read. The press says so and sends nothing.
3. **A cancellation notice on its own stays held:** the engine has no delivery purpose for it (it travels with the agreement). The press says so.
4. **Pricebook Retire.** Carson, 2026-12-14: build with the recommended option; he may change it later. Retire sends `active: false` with the product's revision to the existing product route; a retired product is brought back with the Edit sheet's active switch (the page draws no Restore).
5. **Spanish wording (Carson):** the five new rows' Spanish (the Closeout tab is "Cierre" in one of them) is the builder's wording; a native read is welcome.

## Owner reach: Roof Layer Studio import (2026-12-14)

1. **Where the studio import lives** (`docs/plan/a51-inventory.md` question 1: a control on the Measure tab, or a page of its own inside the office frame). Carson, 2026-12-14: build with the recommended option; he may change it later. It is a page of its own in the office frame at the same address (`/projects/:id/studio-import`), reached from the job Overview's More menu ("Import from Roof Layer Studio…", the Owner, not on a retired job), with a link back to the Measure tab. A control on the Measure tab would have drawn a More button the Measure board does not draw.
2. **The Measure tab has no way to the import (coordinator):** only the Overview's More menu leads there. A link on Measure waits for the design.

## Owner finish: lead sources in Settings (2026-12-14)

1. **Editable lead sources.** Carson, 2026-12-14: build with the recommended option; he may change it later. The Owner renames, adds, retires and restores lead sources in Settings > Lists; built-ins keep their keys, a retired source stays on its old leads, and every change is in the history. "Other" cannot be retired.
2. **The column stays an enum (coordinator):** `project.lead_source` keeps the database enum because lane A60a (PR 247) tags `project`; a lead with an added source stores `other` plus its name and a `project_lead_source` row. Converting the column to a key is a follow-up after PR 247 merges. **Done by owner 10 (migration 280, 2026-12-15):** see "Owner 10: lead sources as keys" below.
3. **Purge (coordinator):** `project_lead_source` is in `PURGE_EMPTIED` and `index_purge_project` (migration 191) empties it; a later lane that redefines the purge function must keep it.
4. **Pickers still on the built-in list (coordinator):** the old map's `NewLeadForm` (being retired by the map lane) and the Lead page's other source pickers (G6, changing the source after create, held) still read the built-in list.
5. **Index list and CSV (coordinator):** an unrenamed built-in shows its stored key text as before; the project CSV adds `lead_source_key` and `lead_source_label`.
## Owner 10: lead sources as keys (2026-12-15)

1. **The key column.** Carson, 2026-12-14: build with the recommended option; he may change it later. `project.lead_source` is text holding the source's key, a foreign key to the company's list (`company_lead_source`); an added source is stored as its own key, not as `other` plus a `project_lead_source` row. Existing projects were converted by a table rewrite (no project row updated, no audit row or revision bump on project).
2. **The built-ins are stored rows.** Carson, 2026-12-14: build with the recommended option; he may change it later. Every company holds the 13 built-ins as rows (revision 1, no person named), seeded by migration 280 and by a trigger on every new company; the seed inserts are in the audit history. A renamed or retired built-in kept its row.
3. **Kept as history (coordinator):** `project_lead_source` rows and `lead_source_other` on migrated added-source projects stay; the server writes no new `project_lead_source` rows; `PURGE_EMPTIED` and `index_purge_project` still empty it. Dropping the table or the unused `lead_source` enum type is a later choice.
4. **The seeding trigger needs the owner login's reach (coordinator):** like `company_first_team` (035), a company inserted by a login that is neither a superuser nor BYPASSRLS cannot write its seed rows under row-level security; bootstrap and `add_company` run as the owner.

## Areas 6: Carson's answers on the Missoula open items (2026-12-15)

Carson, 2026-12-15, answered the coordinator's four recommended answers with "Use recommended answers". [Change note](../changes/2026-12-15-areas6-missoula-answers.md), [task record](../tasks/areas6-missoula-answers.md).

1. Carson, 2026-12-15: Missoula permits that count toward roof age: only a status of exactly "Issued" or "Finaled", what A60e built; "Final" and other words are refused (recommended answer approved). As built: the job's permit lookup maps Issued to Pulled and Finaled to Completed; roof age counts Finaled only (completed work). Letter case and surrounding spaces are ignored. No behaviour change. Consequence: the City of Missoula layer reads "Final", so Missoula roof age stays unknown and a Missoula row is entered by hand. Closed (A60d open item, A60e open item, permits-lead-source.md Montana item 6). **Superseded by areas 6b (Carson, 2026-12-15, recommended answer approved):** roof age for a City of Missoula row counts "Final" or "Finaled", dated by RecordStatusDate, a Roofing row tagged Roof; the job permit lookup still maps "Final" to no state ([change note](../changes/2026-12-15-areas6b-missoula-final-permit.md)).
2. Carson, 2026-12-15: the storm-day words name the area's own zone (recommended answer approved). Missoula reads "A storm day runs from about 5 am to 5 am Mountain time and is named for the day it starts." Sioux Falls keeps "Sioux Falls time" (0 different pixels). Built. Closed.
3. Carson, 2026-12-15: CLK-1 (the company clock) stays America/Chicago until counsel confirms the Montana rules; each job's own dates keep using the job's zone as built (recommended answer approved). Record only; no code change. Reopens when counsel answers.
4. Carson, 2026-12-15: research, do not build, whether Missoula requires a building permit for a residential re-roof (recommended answer approved). Found on 2026-12-15: the City of Missoula requires one (a "Roofing" permit type; a minor patch under 10 ft by 10 ft with no new underlayment is exempt on the City's storm page); Missoula County requires one outside city limits (a re-roof-only permit); the state program does not cover houses of fewer than five units. Sources and the points to confirm with the City and County: [permits-lead-source.md](../spec/permits-lead-source.md), "Missoula re-roof permits". "Permit required" stays Unknown outside Sioux Falls; whether to default it to "yes" for Missoula jobs is Carson's call.

Open questions from this lane:
- The hour in the storm-day words is 12:00 UTC in the zone's standard time, as the Sioux Falls words read CST: Missoula says "about 5 am" though in summer (MDT) the day starts at 6 am, as Sioux Falls says "about 6 am" though in summer (CDT) it starts at 7 am. Carson may prefer the summer hour, when hail falls.
- Whether a Missoula job's "Permit required" should default to "yes" now that the City and County both require a re-roof permit.

## Areas 6b: Carson's answers on the areas 6 open questions (2026-12-15)

Carson, 2026-12-15, answered the three open questions of areas 6 with "Use recommended answers" (relayed by the coordinator after #273 merged). [Change note](../changes/2026-12-15-areas6b-missoula-final-permit.md), [task record](../tasks/areas6b-missoula-final-permit.md). Item 1 replaces areas 6 item 1 ("Finaled only").

1. Carson, 2026-12-15: roof age for Missoula also counts the City of Missoula's "Final" status (what its records use) as a finished permit: "Final" and "Finaled" count toward roof age; "Issued" is read but does not set roof age; exact matches only, other words stay refused; Sioux Falls rules unchanged (recommended answer approved). Built.
   - Choices made for Carson (the A60d recommendation, without which item 1 changes nothing on the City's real rows, which carry no finalize date and no description): a counted Missoula row is dated by its RecordStatusDate, and a Missoula row of permit type "Roofing" tags Roof. An Owner/Admin tag change still wins.
   - Kept as built (the more protective side): the job permit lookup still maps "Final" to no permit state, so a Missoula "Final" row still cannot be saved with "Use these" and never passes readiness or the close gate by itself. The lookup sheet now shows such a row as completed work (the roof-age reading).
2. Carson, 2026-12-15: "Permit required" defaults to Yes for a new job in the Missoula area (the City and the County both require a re-roof permit); the Owner can still change it per job; existing jobs are not changed; Sioux Falls default unchanged (recommended answer approved). Built: a job whose area reads the us-mt-missoula data region and whose address is in Montana (or names no state) starts at Yes, with the region's authority "City of Missoula" as A60e built. A saved permit record keeps its own value.
3. Carson, 2026-12-15: the storm-day hour stays the winter hour (5 am Mountain), as built (recommended answer approved). Record only.

Open questions from this lane:
- Whether the job permit lookup should also map Missoula's "Final" to Completed (it would let "Use these" save such a row and could pass readiness line 4 and the close gate). Kept unmapped.
- The us-mt-missoula region reaches Kalispell (Flathead County) and Hamilton (Ravalli County), which were not researched: a Montana job there in the Missoula area also starts at Yes, and its authority reads "City of Missoula" (A60e). The Owner changes both per job.
- A Missoula County job outside city limits gets the authority "City of Missoula" when Required is Yes (A60e); the County's permit office is the right one there.

## Owner finish: audit and limits for your name and password (2026-12-14)

1. **Audit rows and server limits.** Carson, 2026-12-14: build with the recommended option; he may change it later. A name or password change writes an audit row with no password material; the server checks the name's limits (1 to 100 characters after trimming). Closes items 4 and 5 of "Owner reach: your name and password in Settings".
2. **An audit write that fails after the change (coordinator):** the change has already been saved by Better Auth, and the caller gets an error; the row is not silently lost. A command-line change (`server/cli.js`) writes no audit row.
3. **Password reset by recovery (coordinator):** a password set through a recovery or reset route (owner-only PR 237) writes no audit row; only Settings' change does.
4. **One company's history (coordinator):** the row lands in the session's active company only, though the person's name is the same in every company they belong to (Carson has one).
5. **Readers (coordinator):** the Activity feed lists mapped tables only and the Dashboard's "worked on last" reads project ids only, so an `auth_user` row shows only in the raw audit list and the export.
## Owner finish: sending the notice of cancellation on its own (2026-12-14)

1. **Notice send.** Carson, 2026-12-14: build with the recommended option; he may change it later. The Agreement tab sends the stored notice of cancellation on its own, on an executed agreement only, through the delivery engine at $0; its wording, bytes and every clock are unchanged. Before signing, the notice travels with the agreement as before (the more protective reading). Closes item 3 of "Owner reach: Pricebook Retire and the Document's Send".
2. **For counsel:** a copy sent after both cancellation windows end is allowed (no clock gate); the message reads "<Company>: your roof replacement notice of cancellation for <property>: <link>" and carries no date; the customer page still prints its "Works until the end of …" line beside the notice.
3. **Protective choices (coordinator):** the link's last day is the typed day only (no cap from the long-past quote valid-until day); a notice is never simulated; a notice-only link stays open after a change order or a cancellation and closes only when the agreement is voided.
4. **Document page for other roles (coordinator):** its Send on a notice still draws for Sales and the Project manager, who land on the Agreement tab with no notice send (owner-only use: not built).
## Owner finish: sending the certificate and the warranty (2026-12-14)

1. **Closeout sends.** Carson, 2026-12-14: build with the recommended option; he may change it later. The Closeout tab sends the completion certificate and the warranty through the delivery engine at $0; the Owner's own approval is recorded and no second person is waited on. Closes item 2 of "Owner reach: Pricebook Retire and the Document's Send".
2. **Change orders stay unsent.** Carson, 2026-12-14: build with the recommended option; he may change it later. A change order stays a practice copy until counsel answers (questions 35 and 47), so no send is offered (the more protective option); the Document page says so.
3. **A delivery left in draft or queued (coordinator):** if the approve or the hand-off is refused, the Closeout tab has no control to finish that delivery; a new send makes a new one.
## Owner finish: the consent stamp after a contact change (2026-12-14)

1. **Clear the stamp.** Carson, 2026-12-14: build with the recommended option; he may change it later. A changed phone or email clears the consent stamp (the more protective option): migration 190 replaces 057's trigger so a change of the point's normalized value empties `consent_recorded_by` and `consent_recorded_at` unless consent is answered in the same write. Closes "The consent stamp after a reset" in "Owner reach: editing the lead's contact".
## Owner finish: /crew for the Owner (2026-12-14)

1. **The crew phone for the Owner.** Carson, 2026-12-14: build with the recommended option; he may change it later. The Owner who opens `/crew` goes to `/projects/<id>/production` (with `?job=<id>`) or to the Dashboard; the crew phone page and its code stay for Crew (A39 parked). He stays on `/crew` while the device holds photos not yet on the server, so photos kept on a crew phone are recovered under his sign-in (photo contract). The old property page's "Open crew view" was already hidden for him (owner-reach).
2. **The old-screens layout (coordinator):** `/crew` still mounts under the `old-screens-phone` layout, so the layout is still used after the map lane's PRs; deleting it is A51's, not this lane's.

## Owner 8: job files on the S3 store and in the nightly backup (2026-12-15)

1. **One whole write for files the server receives.** Carson, 2026-12-14: build with the recommended option; he may change it later. A job file, the model file sent in the POST and a Roof Layer Studio file are written by the app with the server's own role, in one PUT to the same private photo bucket, under the same content-addressed key and with the same two guards an upload link signs (the SHA-256 and `if-none-match: *`). No new bucket, no upload link for these files, no infra change: the role already holds `s3:PutObject` on the photo bucket (`infra/aws/iam.tf`), and nothing costs money ([change note](../changes/2026-12-15-owner8-blob-store.md)).
2. **One mirror for every original.** Carson, 2026-12-14: build with the recommended option; he may change it later. The nightly backup keeps job files, model files (ended ones too) and Roof Layer Studio files in the same encrypted mirror folder as the photos (`photos/` locally and offsite), because they share one key scheme: the same bytes are one copy, and no offsite path or bucket rule changes ([change note](../changes/2026-12-15-owner8-backup-files.md)).
3. **A missing or changed file fails the night.** Carson, 2026-12-14: build with the recommended option; he may change it later. The more protective choice: a stored file whose original is missing or does not match its SHA-256 fails the run and raises the Owner's notice ("a stored file's original …"), and is left where it is, since no phone can send it again. These files have no durable mark.
4. **Found (2026-12-15), for Carson:** the project export (`server/project-export.ts`) carries photos, job files and model files but not the job's Roof Layer Studio files, which are now in the nightly backup. Recommended: add them to the export as `studio-files/<id>.json` in an export follow-up. Not built here (out of this lane's scope).

## Owner 9: sign-in lockout (2026-12-14)

1. **The limit.** Carson, 2026-12-14: build with the recommended option; he may change it later. Five straight wrong passwords for one email (LCK-1), or ten from one client address (LCK-2), pause sign-in for that email or address. The first pause is 1 minute (LCK-3) and each new one doubles, up to 15 minutes (LCK-4). A right password resets the counts, and they are forgotten after 24 hours with no failed try (LCK-5). An unknown email is counted and refused exactly like a real one, so the pause never tells anyone whether an account exists. The values are in [constants.md](../spec/constants.md) as recommended defaults.
2. **Who clears it.** Carson, 2026-12-14: build with the recommended option; he may change it later. The Owner clears every lock from "Sign-in locks" (below Settings), or on the server with `node server/cli.js clear-sign-in-locks [--email …]` (runbook, `infra/aws/README.md`). A used set-password token (`cli reset-password`) also clears the account's lock. Two-factor codes and set-password are never refused by this lock; two-factor keeps its own.
3. **What is recorded.** Carson, 2026-12-14: build with the recommended option; he may change it later. The audit history gets one row when a lock starts and one when the Owner clears, never one per failed try (a stranger controls how many there are). No address and no password are recorded.
4. **Open for Carson: someone who knows his email can keep his account paused**, 15 minutes at a time, by typing wrong passwords. The short cap keeps this small: signed-in devices stay signed in, and the CLI clear and a set-password token get him back in. He may raise or lower LCK-1 to LCK-5, or ask for the account pause to apply only to unknown addresses.

## Sample 2: the sample Missoula job (2026-12-15)

Brief: [sample2-missoula-job](../briefs/sample2-missoula-job.md). Each line: Carson, 2026-12-15: build with the recommended option; he may change it later.

1. **The address.** 409 Woodford St, Missoula, MT 59801, a house number the City's address points do not hold (checked 2026-12-15, count 0; 401 and 411 exist). The point (46.861041, -114.002366) is on Woodford St's right-of-way inside the city limits. Neither the City's parcel layer nor the Montana Cadastral layer has a parcel with an ID there, so no owner on record joins to the sample. Every person on the job is fictional (Sam and Sasha Sample, 406-555-0142 and 0143, sam.sample@example.com).
2. **Tagged at birth, never after.** Every sample record is tagged when it is made, by the Add's own requests, and the tag can never be changed. So no real job can be turned into a sample and removed.
3. **Remove deletes the sample's history rows too.** The audit rows that record sample records hold only fictional events. Remove deletes them and writes one row saying the sample job was removed, with the counts. The other choice is to keep them, as the Index's delete for good does.
4. **Sample job numbers start at 90001.** So the real numbering has no gap after a Remove.
5. **The sample stops where a real Missoula job stops.** The Montana rule set (MTR-1 to MTR-5) is unset, so the agreement is held (`rule_set_unknown`). The payment schedule, change order, material order and closeout need an executed agreement, so their screens show held or not ready on the sample. No Montana value is invented, and none is borrowed from South Dakota. Those steps come to the sample by themselves once Carson and counsel sign MTR-1 to MTR-5.
6. **No canvass visit on the sample.** A visit needs a building from the shared building index, and the one nearest the sample point is a real house. Open for Carson: allow a sample visit on a real footprint, or leave it out (chosen).
7. **Sample 1's house is wired in (resolved 2026-12-15).** Add uses sample 1's `fixtures/sample-missoula/house/` (merged as #275, then part 2): the measurements come through the studio importer and the 57 photos through the photo upload, by the manifest.
8. **Household member held.** No API adds a second contact to a job, so the sample job has Sam Sample only; Sasha Sample waits for such a route.
9. **The page address is `/account/practice-job`.** The route table keeps the word "sample" for the design's sample test build; the page and its link read "Sample job".
10. **Sample 1's files in the production image (resolved 2026-12-15).** They ride inside the server build (`server/sample-house-files.ts`), and `.dockerignore` lets only `fixtures/sample-missoula/house/` into the build stage; a real `docker build` of the context showed exactly that folder.
11. **Found and fixed:** quoting a roof whose area came from a Roof Layer Studio confirm answered 500 on main (the quote snapshot refused `roofWholeRoofStudio`); fixed in this lane with existing snapshot hashes unchanged.
12. **The cul-de-sac (Carson, 2026-12-15, through the coordinator: "an entire culdesac of different generated homes of about 12").** Carson, 2026-12-15: build with the recommended option; he may change it later.
    - **Place.** The twelve sample homes move to one fictional street, **Sample Court**, laid around a cul-de-sac centred at 46.8995, -114.081. That is open field in west Missoula, off the Mullan area, so no made-up house sits on a real person's home.
    - **Checks, 2026-12-15 22:06 UTC (counts and IDs only, no owner field):**
      - `City_Limits_mso`: the block -114.0835,46.8980 to -114.0785,46.9010 lies within the city limits (envelope "within", count 1).
      - City `Missoula Address Points_mso`: no address point in that block (count 0); the nearest is about 412 m away.
      - FEMA/ORNL `USA_Structures_View`: no structure within a 500 m box of the centre.
      - The field is one large private parcel. So sample properties must never join to a parcel, an owner on record or a permit, and the follow-up makes the readers skip those joins for a sample property.
    - **Follow-up PR.** The move of the main job from 409 Woodford St, the eleven neighbours and the canvass walk come in a follow-up PR once sample 1's cul-de-sac manifest is on main. It also switches #277's job.
13. **Neighbour stages a Missoula job cannot reach.** "Signed", "in production" and "completed" need an executed agreement, and the Montana rule set is unset (`packages/domain/src/rule-sets.ts:40-46` returns a known rule set only for South Dakota). So those neighbours stop at "quoted" and say held, like the main job.
    - **Open for Carson:** wait for counsel on MTR-1 to MTR-5, or decide otherwise. No sample-only exemption was built.
14. **Canvass states need buildings.** A canvass visit needs a building in the shared building index, and the field has none. The recommended way is sample buildings through the buildings importer's own write path, tagged sample and removed with the rest. This is in the follow-up.
15. **A sample job is signed in person as a practice (resolved 2026-12-16).** Carson, 2026-12-16: "Yes, practice only (Recommended)".
    - A sample job can be handed over, signed and executed in person (migration 313). The signature is a practice, labelled SAMPLE: it never counts as a real executed agreement, sends nothing outward and is removed with the sample.
    - The guard lets through only an in-person, manual, linkless `agreement` hand-over or `executed_copy`, queued or sent. Email and text deliveries, every signed link, every review request (item 16) and every other purpose stay refused.
    - A sample job's executed agreement, payments, work days, clocks and commission stay out of every company-wide report, count, card and calendar unless the request asks (`includeSample=1`); `tests/integration/sample-practice-sign.test.ts` proves a real job's numbers and the next job number are the same with and without it.
    - The Montana warnings are acknowledged on the way, as for a real Missoula job (legal 1). The approver types the valid-until day (CLK-10 is not in the machine-readable constants).
    - Still open: execution and receipt papers carry the SAMPLE line only once PR 312 (`sampleNote`) is on main.
16. **The review request has no draft state.** Its insert records who it was handed to, so for a sample job it is held as "nothing leaves the app".
17. **The sample quote stays a draft (2026-12-15).** With the real constants its total is unknown, so it is held as `total_unknown` and never approved; unknown is not zero, and nothing is filled in. The causes:
    - QTY-3 (waste), PRC-5 (overhead), PRC-6 (margin), PRC-7 and PRC-10 (hidden-condition unit prices) are unset in constants.md;
    - a new company's price book is empty;
    - vent, ice-and-water, nail and deck-sheet counts are not read from a Roof Layer Studio file (`packages/domain/src/studio-intake.ts:306`; the file format carries them).
    - Open for Carson: set those constants and price-book lines. Reading the extra studio counts is a change for the studio-intake owner.
18. **Remove leaves the photo files in S3 (production).**
    - The server's role has no `s3:DeleteObject` (`infra/aws/iam.tf:34-36`, "No delete"), and the photo bucket is versioned (`infra/aws/storage.tf:55-65`). So Remove deletes every sample record, but its photo files stay in the bucket, unreferenced, and Remove reports them as not deleted.
    - On local disk the files are deleted.
    - Open for Carson: grant delete on the photos bucket with a noncurrent-version expiry (an infra PR), or accept the leftover files.
19. **A real job at the sample's exact address would open the sample job (found 2026-12-15; resolved 2026-12-16 by migration 311: a project on a sample property is a sample by inheritance, so it is labelled, never sent and removed with the sample).**
    - `POST /projects` reuses an existing property and its open project at the same normalized address (`server/projects.ts:307`, `:370`). So while the sample exists, a real lead typed as "409 Woodford St" would land in the sample job, and Remove would take it out.
    - The house number does not exist in Missoula, so this is unlikely.
    - Fix for a later lane: refuse a real create at a sample property's address with a sentence ("the sample job holds this address; remove it first").
20. **Carson's answers to the Sample 2 questions (2026-12-16, through the coordinator).**
    - **Prices.** Carson, 2026-12-16: "SAMPLE prices (Recommended)". Made-up prices are used only on sample jobs and labelled SAMPLE wherever they show. They are never used on a real job or a real customer document, and never written into constants.md as Carson's rates. Real jobs still use only constants.md, where unset stays unknown. This answers line 17.
    - **Signing.** Carson, 2026-12-16: "Yes, practice only (Recommended)". A sample job can be signed in person as a practice signature labelled SAMPLE. It never counts as a real executed agreement, never sends, and is removed with the sample. This answers line 15. It works once lane legal 1's gate change is on main.
    - **Remove.** Carson, 2026-12-16: "Delete files too (Recommended)". Remove also deletes the sample's own files from the blob store, on local disk and on S3, and only the sample's. This answers line 18.
    - **Montana rules.** Carson, 2026-12-16: "Warn, don't block". Lane legal 1 (block 340-349) changes the gate so Missoula jobs are signable with a warning. This lane changes neither the gate nor the clocks.

21. **Sample Court projects, PR A (2026-12-16, Carson: "treat each of the houses in the sample neighborhood as a project").** Carson, 2026-12-16: build with the recommended option; he may change it later. Change note: [2026-12-16-sample2-court-projects](../changes/2026-12-16-sample2-court-projects.md).
    - **Done in PR A:** twelve sample projects (lots 1 to 6 up to quoted), the customer and household, wants and needs and the insurance claim as job files in the project export, the SAMPLE price book made by Add, and a versioned closing note (a sample from the first Sample Court Add answers "Remove the old sample job first, then Add.").
    - **Unfielded for Carson (the app has no field; the data is in the job files):** household members as people on a job; contact time and manner beyond per-channel consent; shingle line and colour; gutters, ridge vent and upgrades as choices; budget range; timeline and deadlines; an insurance claim record (insurer, claim number, adjuster, deductible); concerns, access and parking; a roof-inspection report PDF (the app's report prints the permit's inspections).
    - **PR B plan (after #319 merges):** signing to closeout, after a production-path walk of one lot to closed-out on a Missoula company with real constants and no seams; set the reachable stages from that walk; list per lot the warnings Add acknowledges, as dated choices. Lots 9, 10 and 12 are held today at `required_fields` (the company's own legal details, which Add never writes); lot 7 stays the walkable main job and another lot carries the closed-out example.
22. **Sample Court past signing, PR B (2026-12-16).** Carson, 2026-12-16: build with the recommended option; he may change it later. Change note: [2026-12-16-sample2-court-closeout](../changes/2026-12-16-sample2-court-closeout.md).
    - **Done:**
      - Lot 9 is signed with a deposit (practice signature).
      - Lot 10 is in production, with a decking change order.
      - Lot 12 is closed out, with its warranty and certificate.
      - The phase photos (before, during, after) are on each lot's job.
      - The SAMPLE line is on the inspection report, pick list, work order and job record.
      - Lot 7 is unchanged.
    - **Waits on Carson's own values, which Add never writes:**
      - The company's legal name, address and phone (S49). Without them, lots 9, 10 and 12 hold at the agreement.
      - The labor warranty years. Without them, lot 12 holds at the warranty.
      - Once set in Settings, the next Add carries the held lots on.
    - **Held on every signed lot:** material purchase, receipts and the readiness sign-off (`order_hold`: the open cancellation window, and Montana's mail days, which are not set).
    - **Lot 12's final inspection** is a made-up "passed" with the note "Sample: made up. No City record." This reverses item 21's "no City result is invented" for the closed-out lot only.
    - **Open for Carson and sample 7:** the project export carries no generated paper. The contract, notice, execution record, invoice, receipt, change order, certificate and warranty are only rows in its CSVs. The zip for a local app needs them added to the export, or the zip built from their PDF routes.

## Legal 1: legal stops warn with Acknowledge (2026-12-16)

Brief: [legal1-warn-dont-block](../briefs/legal1-warn-dont-block.md); spec: [acknowledge.md](../spec/acknowledge.md); inventory: [docs/tasks/legal1-warn-dont-block.md](../tasks/legal1-warn-dont-block.md).

- Carson, 2026-12-16: "We don't need legal rules. It's just a personal use private app"; asked to choose the scope, he chose "Warn, don't block (Recommended): Missoula jobs (real and sample) can be signed and move on. Where a Montana value isn't set, the app shows a warning instead of stopping, and shows the federal 3-day cancellation reminder that applies everywhere. Nothing invents Montana values."
- Carson, 2026-12-16 (through the coordinator): "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"; "I want that for the entire rooftec app as well. Nothing for the owner should be blocked"; on the three exceptions (sign-in security; signed or accepted versions are never overwritten; an impossible action warns with what to add): "Keep the exceptions".

1. **The Montana values are optional now, not blocking.** MTR-1 to MTR-5 stay Unset in `docs/spec/constants.md`, and counsel's review of them is optional. Until one is set, a Montana job's state window reads "not set" and only the federal window is counted.
2. **The federal date counts on Central time.** The federal window (CLK-4, CLK-5) is counted on the CLK-1 calendar, America/Chicago, as the clock guard requires (A60c/A60e decision; Carson, 2026-12-15, item 3 of that list). Missoula is an hour behind, so the window ends at 11 p.m. Mountain on its last day. Open for Carson: count it on the job's zone (clock-guard work) or keep it.
3. **The Owner override, every job.** The computed release is unchanged. The Owner override no longer waits for the cancellation windows, the oral notice or the signers' acknowledgments: each unmet one is a warning the Owner acknowledges, recorded in the job's history. The clocks still run and show.
4. **The Montana paper.** A Montana agreement prints the same contract and door-to-door notice as a Sioux Falls job, without the storm-damage notice. The contract's South Dakota lines (the deductible-rebate paragraph, the excise line) still print. Open for Carson: a Montana paper, or keep it.
5. **A sample job cannot execute yet.** Execute queues an executed copy for each signer, and a sample job refuses any delivery that is not a draft (`sample_no_send`, migration 310), so a Missoula sample job prepares (with the warning) but does not execute. That is a sample no-send safety rule, left to the sample lane's practice signing.
6. **Kept as stops, by the exceptions:** `required_fields` at prepare (the notice must print the seller's name, address and phone; it says what to add), `time_zone_mismatch` (clock work in another zone), `rule_set_changed` and `rules_pack_changed` (frozen agreements), and the consent and send stops (nothing sends that did not before).
7. **Legal 1, part 3 (2026-12-16).** The signature's delivered-first rule (`not_delivered`) and the peddler licence on a door-knock outcome are now warnings with Acknowledge (`legal.signature.not_delivered`, `legal.canvass.peddler_licence`; migrations 343 (signature) and 370 (canvass, after gates 3's 364) let the database guards pass on the press). Nothing sends that did not before: the consent stops stay, and a sample job still refuses an executed copy (`sample_no_send`). Kept: the permanent do-not-knock (the homeowner's own request; open for Carson, recommended: keep; a Do not knock with no reason now warns, gates 3), and the lien-days acceptance (accepting the statute's reading once; it stops no work, and another value would not come from constants.md). Open: the canvass phone holds a licence-less result instead of asking (the phone has no Acknowledge yet).
8. **The Spanish words** of the new warnings were written in this lane and have not been reviewed by a Spanish speaker.
9. **The canvass phone still holds a door-knock with no peddler licence.** The phone queues results offline and sends them later with no one at the screen (`app/lib/canvass-sync.ts`), so an Acknowledge there needs the press stored with the queued result and a phone-board design. The desktop drawer warns with Acknowledge (part 3). Open for Carson: design the phone's Acknowledge, or keep the hold on the phone.
10. **A peddler-licence press is per person, building and outcome.** Another canvasser, or another outcome on the same building, is asked again (part 3).

## Gates 2, documents and money (2026-12-16)

Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge" and "I want that for the entire rooftec app as well. Nothing for the owner should be blocked". Inventory and plan: [docs/tasks/gates2-documents-money.md](../tasks/gates2-documents-money.md). Carson, 2026-12-16, on the coordinator's three exceptions (sign-in security stays; accepted or signed versions are never overwritten, a new version is made in one step; a truly impossible action warns with what to add): "Keep the exceptions". Recommended options taken for Carson ("just do recommended"); he may change any of them.

1. **An unknown contract total and the installment schedule.** A schedule's amounts are worked out from the contract total (`db/migrations/016_payment_schedule.sql:37`). With the total unknown there is nothing to divide, so entering a schedule stays a stop that says "set the total first". No amount is made up. Open: Carson may want a schedule typed in dollars by hand on an unknown-total job.
2. **A document with a missing legal name, customer name or address prints "unknown" in that field** after the warning and Acknowledge (invoices, receipts, credit memos, change orders, quotes). Open: Carson may prefer the stop for documents that go to the customer.
3. **Option and version limits** (20 options, 100 versions per option, `server/quotes.ts:110`, `:745`, `:827`) become warnings. A database ceiling stays so a runaway loop cannot fill the table. Open: the ceiling's number.
4. **The deposit cap (MNY-7)** becomes a warning with Acknowledge. MNY-7 says counsel checks the deposit against the cancellation window, so legal 1 is told; MNY-7 itself is still unset.
5. **Apply on a change order (D113.10)** turns on behind the warning: the 2026-12-16 quotes are the dated decision D113.10 waited for. Every change order was a practice copy until now.
6. **Kept as stops (truly impossible), each naming what to add:** no stored document, no schedule, no customer, nothing due, a character the PDF font cannot draw, a link with no end day, an unsafe recipient address, a change order with no executed agreement, paying out an unknown commission.
7. **Boundaries.** Consent, opt-out and executed-copy stops in `server/deliveries.ts` and `server/review-request.ts` are legal gates (legal 1). Closeout documents are gates 3's.

## Gates 3: nothing the Owner does is blocked (2026-12-16)

Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"
Carson, 2026-12-16: "I want that for the entire rooftec app as well. Nothing for the owner should be blocked"
Carson, 2026-12-16 (relayed by the coordinator): "Keep the exceptions" (sign-in security stays; signed or accepted versions are never overwritten, an edit makes a new version in one step; a truly impossible action warns with what to add).

This lane converts every stop outside legal (lane legal 1) and documents and money (lane gates 2). The inventory, with file and line, is in [docs/tasks/gates3-owner-never-blocked.md](../tasks/gates3-owner-never-blocked.md). The choices below were made for Carson under "just do recommended"; he may change any of them.

1. **View as stays a preview.** A write while viewing as another role would run under that role's permissions, so the warning instead offers "Leave the preview and do this": one step ends the preview and repeats the action as the Owner.
2. **Delete for good with linked records stays a refusal** (pull request 317). It cannot be undone, so signed papers, payments and photos are never removed. The answer now says the job stays deleted, out of every list, and can still be restored. Deleting a job that is not retired warns, then retires and deletes it.
    - Open for Carson: should delete for good remove a job's linked records too, signed papers, payments and photos included? It cannot be undone. A job with a warning acknowledgement also counts as linked (legal 1's rule), so most jobs now stay on file.
3. **Owner-only mode still refuses adding companies and people** (`server/people.ts:179`; Owner-only mode, item 3 above). It is listed as a choice, not as sign-in security.
4. **Derived quantities (pull request 311).** A second roof-area total on one property is kept after the warning; the quote prices both sections and shows its own "may double count" warning. Material counts past what was ordered, substituted or delivered are stored as typed, and every screen and readiness line clamps them, so nothing reads negative.
5. **A blank reason after Acknowledge** is stored as "No reason given (warning acknowledged)." A new lead with no next action is stored as "No next action set (warning acknowledged)." with today as its due date. A schedule move with no reason is stored blank, because its check allows only the listed reasons.
6. **Still refusals, with no owner yet:**
    - **Lien-clock inputs:** a work day before the agreement is executed; a completion day in the future or before the work began; a material delivery dated outside agreement-signed to today. A warning would feed the lien clock, and legal 1's record does not list them.
    - **Closeout documents:** the certificate and warranty refuse when a fact is missing. Gates 2 handed them to gates 3, to print "unknown".
    - Open for Carson and the coordinator: who converts them, and whether a lien-clock input may be acknowledged.
7. **Kept: a confirmed schedule date with no note.** The note is the evidence of the confirmation, and readiness reads it.
8. **Kept by exception 3 (each says what to add):**
    - deleting the only area;
    - a review result with no request handed over;
    - a work order before the agreement is executed;
    - a property with no address or pin;
    - a lead with no customer;
    - no booking contact.
9. **Not built yet:**
    - the Maps "Changing a permit tag" (it needs a store and a migration; this lane's block 360 to 369 is used up);
    - changing your phone on the profile (the sign-in email stays fixed, sign-in security);
    - Delete on an open job is only on Archive rows of the Index (an open job is deleted from the API, or retired first).
    - Open for Carson: build them, or leave them.
10. **A pitch correction's reason** is still asked for on the Measure tab (the server never requires it). Pull request 321 makes it warn instead.
11. **Warn with Acknowledge is for the Owner and Admins only.** Decided 2026-12-16 by the recommended default (relayed by the coordinator); Carson may revisit. Carson's rule, 2026-12-16, is "Nothing for the owner should be blocked", so when other roles can sign in again they keep the original stops: they see the same messages, with no Acknowledge button. Today only the Owner signs in, and legal 1's block lets any active member acknowledge. That needs a change when other roles return.

### Gates 2 after the lane (2026-12-16)

Choices taken for Carson ("just do recommended"); he may change any of them. Details are in [docs/tasks/gates2-documents-money.md](../tasks/gates2-documents-money.md), "Shipped differently".

1. **Unknown values print "not set"**, the app's existing customer wording, not "unknown". Switching would change every stored document's text and hash.
2. **No "estimate, not measured" label.** Draft values stay off customer documents (R8), and the total reads "not set" instead.
3. **Kept as stops, each saying what to do:**
   - a change order whose lines do not add up;
   - a change with an unknown new total;
   - credits past the installments invoiced;
   - an internal word on a customer document;
   - a schedule on a never-executed agreement;
   - sending a draft version;
   - return or void of an accepted version;
   - a second accepted version.
4. **Option ceiling:** 200 options and 1000 versions in the database, with a warning past 20 and 100.
5. **On the screen, still without Acknowledge** (the server already warns): commission Approve and Pay out; per-row Approve and Hand off on Payments and Quote; an option past 20. A later screen PR.
6. **For legal 1:** executing an agreement on a version with unset validity still stops. Its message should say "record acceptance first".
