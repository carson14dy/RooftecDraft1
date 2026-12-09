# Brief: A50a, Settings part 2 (the Settings panes); A50b, the shell logic (separate)

Project: Rooftec
Tier guess: L (settings, backups, public-data stores, words, and the retirement of the shell's design logic)
Skill stack (DYT Brain, Skill stacks): Screen build

Status: the coordinator's decisions of 2026-12-09 are in. A50a runs through `/mission` (tier L: a migration and roles), with the plan gate before the first builder. A50b has its own brief later.

## Goal
A50's panes join the live Settings page that A49 made: Data and backups, Data sources, Getting ready, Lists, Notifications, Storm and map data, Words, and Your profile. Each is drawn from live data, and a part with no source shows its first-use state. Then Settings goes on `tools/port/port.mjs`'s REWRITTEN list, the sample fixture is retired, the A50 design-text pins are removed, and `app/ui/legacy/` holds no shell logic (plan A50, Done-when).

## Why
Plan A50 (about line 1850), and the Done-when lines the coordinator added on 2026-12-09:
- Settings goes onto REWRITTEN, and the sample fixture is retired;
- A50's panes join the live Settings nav, and their pins are removed.

## Dependencies (plan: A49, A23, A53, A15c)
- **A49:** built, waiting for PR 95 and the merge freeze. A50 starts after it merges.
- **A53, A15c:** merged.
- **A23 (Tools: Activity and Website):** not on main. Ask the coordinator: is A50 blocked on A23, or only the part that needs it?

## Proposed split (for the coordinator)
The Done-when "`app/ui/legacy/` holds no shell logic" covers far more than Settings:
- `_shell.logic.ts` (2,336 lines: SHELL:LOGIC, KIT, FRAME, KIT:SHEETS, KIT:PAPER, KIT:MAP);
- `_Shell.logic.ts`;
- `_docs.logic.ts`.

Every board imports `ShellLogic` from it. So:
- **A50a, the Settings panes:**
  - the A50 panes on the live page, from the sources below;
  - Settings on REWRITTEN, with its sample driven by `values.ts` through a fixture client in `app/sample/` (A24's model);
  - `app/ui/legacy/Settings.logic.ts` retired;
  - `app/sample/office.tsx:148,195` and `screen.tsx:44,191`'s Settings hooks, and `tests/unit/sample-settings-strip.test.ts`, retired with it;
  - the A50 pins removed from `tests/unit/design-leftovers.test.ts` (keep the two A49 ones: the licence row and the conflict line).
- **A50b, the shell logic retired:** `_shell.logic.ts`, `_Shell.logic.ts` and `_docs.logic.ts` leave `app/ui/legacy/`. This is cross-lane, because every office board reads `ShellLogic`, so it needs its own brief and plan gate, likely after more boards are REWRITTEN.

## Server sources per pane (recon, 2026-12-09)
| Pane | Source | Gap |
|---|---|---|
| Data and backups | `GET /system/backups` (`server/api.ts:405`), `backup_run` (`server/backups.ts:127`), export (`api.ts:419-420`) | No restore-check record route. The free-disk figure is stored (migration 034), but there is no bell notice above 80% yet; A50 builds it. |
| Data sources | `server/city-routes.ts`: `/city/permits`, `/city/parcels`, `/city/status`, POST `/city/refresh`, GET `/city/refresh/:id`, `/city/export-uploads` | Confirm "City data as of", the refresh result text, and the refusal for every role but Owner/Admin. Nothing on the pane starts a schedule. |
| Getting ready | `city_license_no`, `excise_license_no` (`PATCH /company`); manufacturer registration per project (`server/closeout-documents.ts`) | Peddler licence: no source. Off, and an open item. |
| Lists | `GET /sources` (`api.ts:308`); `GET /tools/lists` (`server/tools/tasks.ts:174`) | Retire reasons: no source found. Lists feed the New lead sheet. |
| Notifications | `GET/PUT /notifications/choices` (`server/notifications.ts:306,311`); kinds `:66-121` | None. A test: a choice changes what the bell shows. |
| Storm and map data | `server/storm/routes.ts` (sources, reports, days, radar, history) | The alert distance and hail settings: no verified route. |
| Words | `server/words.ts` (list, edit with note, history, restore, refusals) | None. Owner/Admin only. |
| Your profile | `PUT /me/language` (`words.ts:129`) | Name, phone, password: no route found. Language only, or an open item. |

## Pattern
A49's, unchanged:
- `useOffice()`;
- the page in `app/pages/settings/`, with a pure `values.ts`;
- client-side `/api` reads that refetch after writes;
- `has*` flags off, with no sample rows, where there is no source;
- exact per-file pins only;
- links through the shell's `$link` (PR 95's port rule).

## Migrations
This lane's numbers: 047 to 049, and 080 to 089 for anything after 060 (main's highest is 072). The free-disk notice may need none; use 081 if a table or column is needed.

## Acceptance checks (A50a)
- [ ] Integration tests:
  - every role but the Owner or an Admin is refused the Data sources, Words and Lists writes;
  - the backup notice equals `backup_run`;
  - the free-disk notice fires above 80%;
  - a lists change feeds the New lead sheet;
  - a notification choice changes the bell;
  - Words edit, history and restore work, with both refusals;
  - City refresh and upload show their states from A15c's engine on synthetic layers, and nothing starts a schedule.
- [ ] Unit tests: `values.ts` for every A50 pane, `has*` off where there is no source, and the sample fixture draws what the legacy logic drew.
- [ ] Port: `npm run port` with Settings on REWRITTEN; `port:check` matches; `Settings.logic.ts` is gone. The `settings-*` and `role-settings-*` pixel cases are unchanged (31).
- [ ] e2e: every A50 pane on the live page; the A50 pins removed, and `design-leftovers` still green.
- [ ] The full project checks.

## Open questions
- Is A50 blocked on A23, or only the part that needs it? Which pane uses A23?
- Split A50 into A50a (Settings) and A50b (shell logic)?
- The sources with no route: peddler licence, retire reasons, storm alert settings, profile name and phone and password, the restore-check record. Build them in A50, or leave them off as open items?

## Decisions (the coordinator, 2026-12-09)
- **A23.** It feeds the needs-attention queue and the Tools notices, so only the shell-complete proof waits on it ("every search group and every notice kind has a real source"), and that moves to A50b. A50a does not need A23. A53 (`backup_run`) and A15c (permit and parcel stores) are merged on main. A pane whose engine is missing shows its first-use state and is listed as an open item.
- **The split, approved.**
  - **A50a:** the Settings panes; Settings on REWRITTEN, with the `values.ts` sample through a fixture client in `app/sample/`; `Settings.logic.ts` and the sample's Settings hooks retired; the A50 pins removed.
  - **A50b:** retire `_shell.logic.ts`, `_Shell.logic.ts` and `_docs.logic.ts`. Cross-lane, tier L, with its own brief and plan gate; it depends on A23.

  A50's Done-when in the plan is rewritten to point the shell-logic and the "every search group and notice kind" proof at A50b.
- **What A50a builds:**
  - the free-disk figure and its bell notice above 80% (named in the plan);
  - the restore-check record (named in A50's Files; `ops/backup/restore-check.sh` already produces the result).

  Both use migration **081** if a table or column is needed.
- **Left off as open items:**
  - the peddler licence and registration records (W56 defers the licence);
  - retire reasons;
  - the storm alert settings (W18 lines whose values are unset);
  - the profile's name, phone and password.
