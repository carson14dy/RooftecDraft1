# Brief: A50b, the shell's sources, Settings on REWRITTEN, and the shell logic's exit condition

Project: Rooftec
Tier guess: L (the sample build's logic, the port tool, the shell's notices and search; four tickets)
Skill stack (DYT Brain, Skill stacks): Screen build

Status: 2026-12-10. The coordinator assigned A50b once A23 was on main (A23 merged as PR 109). Recon is done and this brief is written; the plan gate comes next.

## Goal
Carson's office frame shows only notices and search groups that have a real source, and switching language changes the frame at once. Settings joins the port's REWRITTEN list: the sample build draws it through `app/pages/settings/values.ts`, `Settings.logic.ts` is gone, and the 31 Settings pictures are unchanged. Retiring the shell's own design logic is recorded as an exit condition, with the task each remaining board waits on.

## Why
- **The plan.** A50's Done-when (docs/plan/rooftec-app-plan.md, the A50b part) says:
  - every search group and every notice kind has a real source;
  - Settings is on REWRITTEN and its sample fixture is retired;
  - `app/ui/legacy/` holds no shell logic.
- **A50a's T4.** It moved here on 2026-12-10 (A50a brief).
- **The language bug.** The coordinator gave A50b the `people.setLanguage` reload bug (2026-12-10).

## The split (AWS lane, 2026-12-10; the coordinator may overrule)
The coordinator framed A50b as one task, but its headline cannot close in one lane:
- `app/sample/screen.tsx:136-138` loads each board's design logic from `app/ui/legacy/<board>.logic.ts`.
- Every one of the 27 legacy boards extends `ShellLogic` from `_shell.logic.ts`.
- `tools/port/port.mjs:228-229` regenerates `_shell.logic.ts` and `_docs.logic.ts` from the design on every run.
- The sample's framed boards draw their frame values (`sh*`) from the board's own `ShellLogic` instance (`app/sample/office.tsx:455` onward). Sign in's `DCLogic` base (`app/sample/signin-client.ts:74`) says nothing here, because Sign in has no office frame.

So `_shell.logic.ts`, `_Shell.logic.ts` and `_docs.logic.ts` can leave only when two things are both true:
1. every framed board is on REWRITTEN;
2. the sample build draws its frame from `app/shell` on fixture data, not from `ShellLogic`.

That makes it an exit condition (below), not a ticket. It is not met by moving or renaming the files. The rest ships as one pull request per ticket, cheapest first.

## Tickets
- **B1, the language switch.**
  - **Symptom:** after a language change, the frame keeps the old language until a reload. `tests/e2e/a50-settings.spec.ts` reloads to pass.
  - **Path:** `app/shell/people.ts:67` and `:76-80` (`markViewerStale` and `revalidate`), `app/routes/_office.tsx:50-52` (`shouldRevalidate`), and `:87-88` (`useShellWords`).
  - **Done:** an e2e test that fails without a reload and passes after the fix, and the reload removed from the a50 spec. The root cause is found by observation first (in progress).
- **B2, sources for the shell's notices and search.**
  - **The notice rows** (`app/shell/popups/live.ts:41-46`, `NOTICES_FOR`, "the notices a person can choose in Settings, by seat") are drawn in the shell's popup (`live.ts:298`, `shNfmRows`, then `_shell/Popups.tsx:716`). Two unsourced rows were drawn, "Leads waiting on a first call" and "Visits and inspections to confirm", but only in the read-only popup (`shSetRead`) that a Project manager, Sales or the General contractor sees; the Owner's popup (`shSetOwner`) never draws the rows (corrected 2026-12-10). Across the seats, four have a registry kind:
    - Deliveries → `material_delivery`;
    - Quote versions waiting → `quote_waiting_approval`;
    - Change orders waiting → `change_order_waiting`;
    - approvals and returns on your quotes → `quote_decision`.

    Seven have none: site reviews, punch items, change orders sent for pricing, jobs to assign, readiness sign-offs, leads waiting on a first call, and visits to confirm.
  - **Change (AWS lane, 2026-12-10):**
    - **The source:** the rows are the viewer's own choices that are on, from `GET /notifications/choices`, which the server already limits through `mayReceive`. Your profile reads the same route. There is no per-seat list on the client.
    - **The labels:** they come from `notice-labels.ts`, which moves from `app/pages/settings/` to `app/shell/` with its test. The shell does not import from `app/pages/`.
    - **No rows:** a seat with none draws one empty-state line in the app's words, not a bare heading.
    - **No new kinds:** no notice kind is added for an engine that is not built. Each missing one is an open item.
    - **Before building:** check that the rows and the Messages group are data, not fixed text in the generated shell block. If either is fixed text, the fix is a port rule on the shell. The shell is in every picture, so only CI's pinned image can judge it.
  - **Search** (`server/search.ts`): jobs, customers, addresses, notes and documents have server branches. Messages is `run: none` (`:147`), so the frame does not offer it until a messages engine exists.
  - **Done:** unit tests cover the rows built from the choices answer (and the empty state). An e2e test shows no unsourced row or group in English or Español.
- **B3a, the live page behind the design** (a pull request before the fixture). It covers each difference the A50a T4 builder found where Carson's page lags the design, now that their engines are on main. Each item is checked, then fixed or left with a dated decision:
  - the Pricebook link on PB rows (A43 is on main);
  - Provisional rows drawn as known;
  - "no code" on rows without an id;
  - the Booking contact on Company (A22's engine is on main).
- **B3b, Settings on REWRITTEN** (A50a's T4).
  - **Mechanism:** A24's.
    - `app/sample/settings-client.ts` builds a `SettingsInput` at runtime from `fixtures/canvas/registry.ts` (291 of Settings' 686 literals are already there) and calls `settingsValues()`.
    - `logicFor` (`app/sample/screen.tsx:136`) returns it for `Settings`.
  - **The design's remaining text:**
    - **Counts** (`Settings.logic.ts`, 686 distinct quoted literals of 4+ characters after stripping the quotes): 241 are already in `app/pages/settings/` (as substrings), 105 are word-file values (exact), 291 are in the registry (as substrings), and 321 are in none. Substring matching of short literals overcounts, so the real figure is settled by drafting the data file.
    - **Home:** the registry is generated by the port (`port.mjs:227`), so rows added by hand would not survive. The 321 go in one data file in the sample build, `app/sample/settings-design.ts`, at runtime.
    - **Forbidden words:** the count found one ("Carson DeYoung"). Stripping the quotes hides the `notifications?["'`]` rule, so the pin count is whatever `design-leftovers` reports on the drafted file. Each one is an exact per-file pin. No pattern.
    - **The settings-list guard:** check whether `tests/unit/client-bundle.test.ts`'s `holdsBack` rule scans `app/sample/`. The canvas checks press the chips that draw "What it holds back".
    - **The base:** state what `SampleSettings` extends. If it must extend `ShellLogic` for the sample frame, the exit condition's second part covers it.
  - **Three piles for each picture difference:**
    - **Live page behind the design:** a live fix, or a recorded decision.
    - **Recorded decision** (single user, Payments off): a data input to `values.ts`, like A50a's first five.
    - **Design-only state:** the Settings Website pane, which the live app moved to Tools under A23; the `access` pane; unbuilt parts. The fixture lays these over `settingsValues()`'s output inside `app/sample/`, and `values.ts` gets no input for them.
  - **Retired:** `Settings.logic.ts`, its sample hooks (`app/sample/office.tsx`, `screen.tsx`), and `tests/unit/sample-settings-strip.test.ts`.
  - **Proof:**
    - the 31 `settings-*` and `role-settings-*` pictures at 0 different pixels in CI's pinned image, and the canvas checks;
    - the inner loop, a rendered-HTML comparison per case captured on main first, since the host browser is Chromium 158 and the goldens are 153.
- **Exit condition, retiring the shell logic.** It is met when both parts above hold. The plan's tasks below make each page live; none of them has put its board on REWRITTEN. Live pages such as the Dashboard (A25a) and Settings (A49, A50a) are still off it, and REWRITTEN holds only SignIn. **Who moves each live board onto REWRITTEN is unassigned. That is a question for the coordinator.** The plan's port tasks are:

  | Tasks | Boards |
  |---|---|
  | A25a/A25b/A26 | Artboard-brj7 |
  | A27a/A27b | Pipeline |
  | A28 | Survey2-Project |
  | A29 | Project-Lead |
  | A30 | Project-Measure |
  | A31a/A31b | Survey2-Quote |
  | A32 | Document |
  | A33 | Project-Agreement |
  | A34 | Project-Payments |
  | A35 | Project-Materials |
  | A36a/A36b | Project-Production |
  | A37 | Project-Closeout |
  | A38 | Customer-Link |
  | A39 | Survey2-Crew |
  | A40 | Field-Sales |
  | A41 | Maps |
  | A42 | Canvass, Canvass-Phone |
  | A43 | Pricebook |
  | A44b | TeamHub |
  | A45 | TeamHub-Customers, CustomerDrawer |
  | A46 | TeamHub-People |
  | A47 | Index |
  | A48b | Reports |
  | A50b | Settings |

  Tools' tabs are A21, A22 and A23. Then `port.mjs` stops emitting the shell logic, and `app/sample/screen.tsx`'s legacy loader goes. The plan's A50b Done-when is to be rewritten to say this. It is not built here.

## Constraints
- Carson's rules (CLAUDE.md): unknown is not zero; values come from constants.md; no real data in git or a fixture; exact per-file pins only.
- No new notice kind or search source for an engine that is not built.
- One push per ticket, gated on the unit suite; merge on a green current head.

## Acceptance checks
- [ ] B1: the new e2e test fails on main and passes on the fix; `tests/e2e/a50-settings.spec.ts` has no reload in its language case.
- [ ] B2: unit tests hold the shell's notice rows equal to the registry's kinds for each seat; an e2e test shows no unsourced row or search group, in English and Español.
- [ ] B3: `npm run port:check` with `Settings` on REWRITTEN; `app/ui/legacy/Settings.logic.ts` is gone; CI's pixel gate shows the 31 Settings cases at 0 different pixels; the canvas checks pass.
- [ ] Every ticket: typecheck, `npm test`, words, secrets; the task record and change note.

## Branches
One branch and one pull request per ticket, each from main: `claude/a50b-shell-logic` (B1 and this brief), then B2, B3a and B3b in turn.

## Open questions
- **For the coordinator:** who moves each live board onto REWRITTEN, and does the sample's frame move to `app/shell` on fixture data (the exit condition's second part)? Neither blocks B1 to B3.
- The unsourced notice rows and the Messages search group become open items for the tasks that build their engines.
