# Brief: A50a, Settings part 2 (the Settings panes); A50b, the shell logic (separate)

Project: Rooftec
Tier guess: L (settings, backups, public-data stores, words, and the retirement of the shell's design logic)
Skill stack (DYT Brain, Skill stacks): Screen build

Status: the coordinator's decisions of 2026-12-09 are in. A50a runs through `/mission` (tier L: a migration and roles), with the plan gate before the first builder. A50b has its own brief later.

## Goal
A50's panes join the live Settings page that A49 made: Data and backups, Data sources, Getting ready, Lists, Notifications, Storm and map data, Words, and Your profile. Each is drawn from live data, and a part with no source shows its first-use state. Then Settings goes on `tools/port/port.mjs`'s REWRITTEN list, the sample fixture is retired, the A50 design-text pins are removed, and `app/ui/legacy/` holds no shell logic (plan A50, Done-when). [2026-12-10: the last clause, Settings on REWRITTEN and the sample fixture's retirement, is A50b's.]

## Why
Plan A50 (about line 1850), and the Done-when lines the coordinator added on 2026-12-09:
- Settings goes onto REWRITTEN, and the sample fixture is retired; (A50b since 2026-12-10)
- A50's panes join the live Settings nav, and their pins are removed.

## Dependencies (plan: A49, A23, A53, A15c)
- **A49:** built, waiting for PR 95 and the merge freeze. A50 starts after it merges.
- **A53, A15c:** merged.
- **A23 (Tools: Activity and Website):** not on main; A50a does not need it (Decisions below).

## Scope (A50a, as decided)
- The A50 panes on the live page, from the sources below.
- (Moved to A50b, 2026-12-10) Settings on REWRITTEN, its sample driven by `values.ts` through a fixture client.
- (Moved to A50b, 2026-12-10) `app/ui/legacy/Settings.logic.ts` retired, with `app/sample/office.tsx:148,195`'s and `screen.tsx:44,191`'s Settings hooks and `tests/unit/sample-settings-strip.test.ts`.
- (Moved to A50b where the live page does not already hold them, 2026-12-10) The A50 pins in `tests/unit/design-leftovers.test.ts` settled as "Design text on the live page" below; the two A49 pins (the licence row warning and the conflict line) stay.

A50b (retiring `_shell.logic.ts`, `_Shell.logic.ts` and `_docs.logic.ts`, which every board reads as `ShellLogic`) has its own brief.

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
This lane's numbers: 047 to 049, and 080 to 089 for anything after 060 (main's highest is 072). A50a uses **081** (T1).

## The sample without the legacy logic (A50b, moved 2026-12-10)
2026-12-10, AWS lane, per the coordinator's A23 rule: T4 moves to A50b. The plan-gate text of 2026-12-09 that stood here (five data-driven choices, and a fixture client built from `fixtures/canvas/registry.ts` with no new pin) is withdrawn as written, for three reasons:
- the Website picture needs A23's Website pane, which is not on main;
- the design's sentences (about 400 literals in `Settings.logic.ts`) have no source in `fixtures/canvas/registry.ts` or the word files;
- `design-leftovers` scans `app/` for forbidden words only, so the claim that no new pin is needed was wrong.

A50b's first steps:
1. Recount the literals against `app/pages/settings` (the live page now draws most panes, so the count is of what the sample still needs).
2. Decide the home for the design text defaults: the registry, after checking it is not generated or pinned.
3. Then the five single-user choices as data the caller passes (roles matrix, payments state, group ids, time zone row, the `access` pane), each with its own unit test, and `app/sample/settings-client.ts`.

## Design text on the live page (plan gate, 2026-12-09)
Data cannot override fixed text in `app/ui/generated/_pages/Settings.tsx`, so:
- **The design's Data block** ("Last backup 3:17 am today …", "2.1 GB of 8 GB photos") is never drawn live: `pgIs.data` stays false on the live page and true only in the fixture. The live Data and backups pane is A49's app-drawn `#st-backup` section, extended by T3 with the real disk figure and the last restore check, in the app's own words, from `GET /system/backups`. No sample value from the design carries over, and an e2e check proves the design's sample strings ("3:17 am", "2.1 GB of 8 GB") are absent (coordinator, 2026-12-09).
- **The bell sentences** (the seven A50 pins, `tests/unit/design-leftovers.test.ts:125-130`), approved by the coordinator 2026-12-09: a sentence that is true of the product (its notice kind is in `server/notifications.ts`'s registry: the backup line, the two Notifications headings) stays as an exact pin with the reason "drawn live; true: notice kind `<key>`"; a sentence with no notice kind behind it (the licence-expiry line, the storm alert line, both off as open items) sits under a part the live page never draws. No pattern allowlist.

## Tickets (A50a)
Order: T1, then T2 (may start once T1's shapes below are fixed), then T3. T4 moved to A50b.
- **T1, server** (tier L: migration and roles). Files: `db/migrations/081_restore_check_disk.sql`, `server/backups.ts`, `server/api.ts` (`GET /system/backups`), `server/notifications.ts` (a new kind through the registry, no separate path), `ops/backup/backup.sh` (pass the disk's total bytes), `ops/backup/restore-check.sh` (write one record at the end, pass or fail; nothing else in the drill changes), `server/cli.js` if the record goes through it, `tests/integration/a50-settings.test.ts`, the `backups` unit tests.
  - Migration 081: `backup_run.disk_total_bytes bigint` (null on older runs); table `restore_check` (installation-wide like `backup_run`: id, `checked_at`, `backup_file`, `result` in ('passed','failed'), `detail`), written only by the drill, read by Owner/Admin through the API.
  - Shapes: `GET /system/backups` adds `disk: { freeBytes, totalBytes, usedPct } | null` (from the latest finished run; null when unknown, never 0) and `restoreChecks: [{ checkedAt, result, detail }]` (newest first, at most 5).
  - Notice kind `disk_space`: Owner/Admin, raised when a run finishes with used > 80%, once per crossing.
  - Proof: the integration tests, CI's database job (the backup scripts run end to end there) and the existing backups unit tests.
- **T2, `values.ts`**: the A50 panes from the sources table and T1's shapes; the five data-driven choices above, each with a unit test; `has*` off where there is no source. Files: `app/pages/settings/values.ts`, `tests/unit/settings-values.test.ts`.
- **T3, live page** (first step: the port gate below): the A50 panes in the live nav and their wiring (client reads that refetch after writes; Owner/Admin-only writes), the Data pane's restore-check and disk lines, e2e. Files: `app/pages/settings/SettingsPage.tsx`, words, `tests/e2e/a49-settings.spec.ts` (renamed or joined by `a50-settings.spec.ts`).
- **T4 moved to A50b** (2026-12-10, AWS lane, per the coordinator's A23 rule: T4 moves to A50b). It was: Settings on REWRITTEN; `app/sample/settings-client.ts`; `Settings.logic.ts`, the sample hooks and `sample-settings-strip.test.ts` removed; the A50 pins settled. Reasons are under "The sample without the legacy logic". A50b's brief owns it, with the port and sample files.

**The port gate (T2 finding, 2026-12-09).** `app/ui/generated/_pages/Settings.tsx` gates on `pgIs.*` only, so the parts with no source are fixed text the board draws whenever their pane is on: the peddler licence row (Getting ready), the retire-reasons list (Lists) and the storm alert block ("In use now: unknown"). T3 part 1 (07514ab) found two more on the Notifications pane, the "Alerts on this device" switch (no handler) and "A change applies to everyone with that role" (untrue for per-person choices). A DOM effect that hid them failed review (in Español it missed them, and they flashed for a frame), so it is removed and the Notifications pane stays off live with the other three until the gate lands. `values.ts` already sets their `has*` flags off. Before T3 turns a pane on, `tools/port/port.mjs` gains the same kind of rule as `GATED_HEADINGS` (PR 91) that wraps each of those parts in its `has*` flag, with a `tests/unit/port-pages.test.ts` case per part. The sample fixture sets the flags on, so the 31 pictures do not change.

## Acceptance checks (A50a)
- [ ] Integration tests:
  - every role but the Owner or an Admin is refused the Data sources, Words and Lists writes, and the Data sources reads;
  - the backup notice equals `backup_run`; the disk figure is null, not 0, when unknown;
  - the `disk_space` notice fires above 80% and not at or below it;
  - a restore-check record (passed and failed) reaches `GET /system/backups`;
  - a lists change feeds the New lead sheet;
  - a notification choice changes the bell;
  - Words edit, history and restore work, with both refusals;
  - City refresh and upload show their states from A15c's engine on **synthetic** layers (counts, dates and upload results only: no permit or parcel data, owner names or contractor names in git or a fixture), and nothing on the pane starts a schedule.
- [ ] Unit tests: `values.ts` for every A50 pane; `has*` off where there is no source; each of the five data-driven choices.
- [ ] Port (A50b since 2026-12-10): `npm run port` with Settings on REWRITTEN; `port:check` matches; `Settings.logic.ts` is gone. In A50a the 31 `settings-*` and `role-settings-*` pixel cases stay unchanged.
- [ ] e2e: every A50 pane on the live page; no sample figure from the design's Data block in the DOM; `design-leftovers` green with the pins as decided.
- [ ] The full project checks.

## Branch
`claude/a50-settings` sits on A49's unmerged branch. No PR until A49 merges; then merge main (with PR 95's `$link` rule) and rerun `npm run port`.

## Decisions (the coordinator, 2026-12-09)
- **A23.** It feeds the needs-attention queue and the Tools notices, so only the shell-complete proof waits on it ("every search group and every notice kind has a real source"), and that moves to A50b. A50a does not need A23. A53 (`backup_run`) and A15c (permit and parcel stores) are merged on main. A pane whose engine is missing shows its first-use state and is listed as an open item.
- **The split, approved.**
  - **A50a:** the Settings panes (T1 to T3). Settings on REWRITTEN, the `values.ts` sample fixture, and `Settings.logic.ts`'s retirement moved to A50b on 2026-12-10.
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
