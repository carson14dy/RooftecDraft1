# Task record: A43 screen, the Pricebook page

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A43 of the app plan ("A43 · Pricebook, custom prices and the price import"): the screen, split off as A43b. Tier L (prices and roles) |
| Approved | Plan row A43 (`docs/plan/rooftec-app-plan.md:1782-1792`). Carson's standing approval to work the tasks in order (2026-11-06). Coordinator assigned the screen 2026-12-12 after Carson found Price book still opened the old Cream page. Brief `docs/briefs/a43-pricebook-screen.md` (decisions 1 to 10) |
| Goal | The Pricebook page on `claude/a43-pricebook-screen`: per-line, per-person flags from the write routes' own checks; the import sheet; the Recipe tab read-only; the Standing price for Owner/Admin; the old page retired |
| Branch | `claude/a43-pricebook-screen`, from main `c26640e9` (merged into the branch as `ab020ea5`). Main merged again (`a570319b`). PR #170 |
| Files | `app/pages/pricebook/{Pricebook.tsx,bag.ts,data.ts,import.ts,repin-keys.ts,tabs.ts,words.ts,writes.ts}`; `app/routes/pricebook.tsx`; `app/routes.ts`; `app/shell/links.ts`; `server/pricebook.ts`; `server/settings.ts`; `design/canvas/v1/Pricebook.dc.html` (re-pin), `SHA256SUMS`, manifest, generated files, port report; `public/words/en.json` and `es.json`; tests listed in the change note; the brief |
| Effort | Not measured |
| Wall clock | Start 18:44 UTC 2026-12-12; records written 20:01 UTC |
| Provider wait, user wait | Provider wait: not measured. User wait: 0 |
| Cost | $0 |
| Agents | Explore x3; builder x3 (T1 core page, T2a import sheet, T2b remaining tabs); fixer x1; checker x1; reviewer x2; scribe |
| Gates | Advisor plan gate, held once on six points, settled. Done gate: held once (lost-reply proof on a keyed route, seeing prices tied to a write flag, the screen-done claim, pitch input), then settled |
| Exit lines | Plan "Done when: the Pricebook meets screen done": NOT MET and not measured — the pixel gate renders the sample build, not the production page; Suppliers and hidden conditions are held. The A43 row stays open. Other rev 17 exit lines: not run (the brief names none) |

## Decisions

The dated decision lines are in `docs/changes/2026-12-12-A43-screen.md` (a to l) and in `docs/decisions/decision-register.md`.

## Checks and defects

Checks were run locally after merging main `c26640e9`.

| Check | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm test` (unit) | 230 files; 4,217 passed, 5 skipped |
| `npm run port:check` | 131 match |
| `npm run words:check` | 6,303 keys in each language |
| `npm run secrets:check`, `npm run licenses:check`, `npm run constants:check` | PASS |
| `npm run build`, `npm run draft:check` (241 files), then `client-bundle.test.ts` | 52 passed |
| Integration: a43-*, t11-pricebook, a15-sweeps, a49-settings, a50-settings, a16b-view-as | 9 files; 95 passed. Then a43-* and a15-sweeps after the fixes: 51 passed |
| Playwright: a43-pricebook, a49, a50, design-cream-3, t11 | 15 passed. a43-pricebook alone after the fixes: 6 passed |
| Whole integration suite | Not run locally (out of memory). Runs in CI |
| After the done-gate fixes (main `a570319b` merged) | unit 4,219 passed (then the Jaran view-as case: bag test 36 passed); a43-* and a15-sweeps 52 passed (an identical retry gives one price event); e2e a43-pricebook 6 passed (lost reply on a price re-entry; abort then 502 then success on one key) |
| CI on `c1efaefc` | 16 passed, 2 skipped (integration 3 shards, end-to-end, sample build smoke, pixel gate 2 shards, canvas checks 4 shards, Node 26 checks) |

Defects found in review, all fixed and re-checked:

1. SHOULD-FIX: the state note showed above visible prices for granted Sales and Project manager.
2. SHOULD-FIX: the money parser stripped commas and spaces.
3. SHOULD-FIX: the hash decode was unguarded.
4. SHOULD-FIX: the import refreshed after a closed sheet.
5. NIT: held toast wording.
6. NIT: a key per press.
7. NIT: an unavailable product's price.
8. NIT: a thin rate leak test.

No BLOCKER.

Done gate, held once, then fixed:

9. A retry after a lost reply was not proven recorded once on a keyed route, and a 5xx minted a new key: the key now stays until the server answers with a 2xx or 4xx; an integration test shows an identical retry gives one price event; the e2e drops a real reply on a price re-entry.
10. Seeing prices hung on a write flag (`pgMayPrice = showsCosts && may.import`), so the Owner viewing as Jaran or a granted Sales saw no prices: new hole `pgSeePrice` (follows `showsCosts`); bag cases for both, the Jaran case as the General contractor.
11. The screen-done claim: the pixel gate renders the sample build, so screen done is recorded as not measured.
12. Pitch fields (LAB-2, LAB-4) accepted `$` and commas: `pitchOf`.

## Exit lines

| Line | Result |
|---|---|
| Pixel gate, Pricebook cases (sample build, both sizes, role cases) | Passed in CI on `c1efaefc`: proves the re-pins kept the sample board; does not measure the production page |
| Plan "Done when: screen done" | Not met, not measured (production page not compared; Suppliers and hidden conditions held). The A43 row stays open |
| Parity test for Owner, Gabe, Eli, Jaran and the empty company | Passed locally (`a43-pricebook-parity`) |
| Other rev 17 exit lines | Not run |

## Screen-done verification (2026-12-13, lane "screens 5")

Re-checked against the plan's "screen done" (`docs/plan/rooftec-app-plan.md:1124`) on main `41471d7b`. The row stays open: two clauses fail, and neither is a gap this lane could close without a separate task or a Carson decision.

| Clause | Result | Evidence | Who closes it |
|---|---|---|---|
| Owner, full seed, both sizes, 0 px | Pass on the sample build; production page not measured | `pricebook-1440x900`, `pricebook-390x844` (`tests/visual/cases-a7c.ts:34-39`) green in CI. The pixel gate renders the sample build (`tests/visual/playwright.config.ts`), so the cases prove the re-pin kept the design's board (defect 11 above) | A production-seed pixel harness (no task owns it yet) |
| First-use state on an empty company | Pass on the sample build | `pricebook-first-use` (`cases-a7c.ts:86`) | Same caveat |
| Gabe, Eli, Jaran, Allen | Pass on the sample build | `pricebook-gabe`, `-eli`, `-gc` (Jaran), `-pm` (`cases-a7c.ts:82-85`); the live page by `a43-pricebook-parity` (Owner, Gabe, Eli, Jaran, empty company) | Same caveat |
| Ten canvas checks | 8 of 10 run and pass | `tests/e2e/canvas-gate/pages.ts:42`, depth top; checks 1 and 2 (the design detector) need the outside tool | `CANVAS_DETECTOR` (outside tool) |
| No sample data in the production build | Pass | `npm run build`, then `tests/unit/client-bundle.test.ts` (`routes/pricebook` in the forbidden-set list, `:290`) and `node draft/check-static.mjs --prod` (256 files, 11 sentinels), 2026-12-13 | — |
| No design logic in `app/ui/legacy/` | **Fail** | `app/ui/legacy/Pricebook.logic.ts` (39,934 bytes), imported by `app/pages/pricebook/bag.ts` and the parity test | A rewrite task of its own (tier L: prices and roles), as A24, A50b and A36b did (`REWRITTEN`, `tools/port/port.mjs:344`) |
| No line in the open-items list | **Fail** | `docs/plan/open-items.md:311, 316-318, 440-446, 523, 525-532` | Carson for items 2 to 5 and 7 of "A43 screen" and item 10 of A43b; the rest by the rewrite task |

Two wording gaps checked against the design: the pack words ("whole pieces, rounded up", `app/pages/pricebook/tabs.ts:91`) are dated decision k of `docs/changes/2026-12-12-A43-screen.md`; the design's "10 ft" comes from its sample rows (`design/canvas/v1/Pricebook.dc.html:2504, 8810`), and the live recipe holds no piece length. The Recipe "Ordered" column draws "—" (`tabs.ts:99`), where the design's sample shows job P-1036's ordered quantities ("Ordered on P-1036", `Pricebook.dc.html:8814`); the price book is company-wide, so which job's orders the column should show is a question for Carson (no dated decision covers it).
