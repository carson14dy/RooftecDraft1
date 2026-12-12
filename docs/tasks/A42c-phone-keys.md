# A42c Canvass phone: the key table (contract for T3)

Read from `app/ui/generated/Canvass-Phone.tsx` (the whole board, `design/canvas/v1/Canvass-Phone.dc.html` sha256 `dbe0167c1578c0a5`; 38 distinct `v.pg*` keys, plus 12 frame keys: ten plain `sh*` and `shp`/`shx`) and the design logic `pageVals()` (`Canvass-Phone.dc.html:8450-8535`, copied at `app/ui/legacy/Canvass-Phone.logic.ts`, draft-only). Sample text is the design's (Eli Vos, Sales; `PHONE_DOORS`, `Canvass-Phone.dc.html:2143`).
Source words: **phone** = the brief's `GET /api/canvass/phone` answer as last stored in `rooftec-canvass` `doors` (T1/T2); **door** = `GET /api/canvass/buildings/:id` (`BuildingCanvassBody`, online only unless T2 caches it); **store** = `outbox` / `held`; **viewer** = the signed-in person (`app/lib/viewer.ts`: `name`, `roleName`, `initials`, `timeZone`); **client** = page state. Unknown is never zero (invariant 6). Ids are `shortId()` (`app/pages/shared/building-drawer.ts:67`), never the design's "b-es-105".
Counting: a key with sub-fields (`pgD`, `pgRows`, `pgCnt`, `pgHelpRows`) counts once, by whether the live page draws it; its sub-fields are classed in their own table. Fixed literals that are not keys are listed apart and are not in the 38.

## Task A: where P-101's address line comes from (answer)

- The drawer's "Address" row is `kitBdAddrLine` = `"<parcel address> (City parcel)"` or `"unknown"` (`app/pages/shared/building-drawer.ts:185,210`). Its source is `drawer.parcel.address` from `GET /api/maps/buildings/:id/drawer` (`app/pages/canvass/client.ts:96`), which is `city_parcel.address` read through the role's parcel view (`server/map/drawer.ts:197-202,257`; views `db/migrations/051_city_stores.sql:360-375`).
- The `parcel` key is sent to every role with `city.read` (`server/map/drawer.ts:153,175`). That is Owner/Admin, Project manager, Sales and the General contractor (`packages/domain/src/access.ts:50`; `city_parcel_site` grants the same four at `051_city_stores.sql:360-362`; `tests/integration/a41-drawer.test.ts:184` checks the contractor reads `city_parcel_site`). Crew have no `property.read` and are refused the drawer. So every role that may use the phone (`canvass.record`: Owner/Admin, PM, Sales) is shown the site address in P-101 today. The gate is per person (`can(a, "city.read")`, `drawer.ts:153`), not a role list, so T1 should repeat that check.
- It reads "unknown" when the drawer is not read, when the building's point falls in zero parcels or in several distinct ones (`drawer.ts:201-202`), or when the parcel's address is empty. The drawer's title is not an address: it is the use plus "near lat, lng" (`building-drawer.ts:188`). The Maps panel title uses the same `drawer.parcel.address`, else "Address unknown" (`app/pages/maps/values.ts:325`).
- Permit history matches on `history.address` (`drawer.ts:208`): the parcel's address, falling back to the company's own property at the building. `kitBdAddrLine` does not use that fallback.
- Stale or stricter rules:
  - `app/pages/maps/types.ts:121` says `parcel` and `history` are absent for the General contractor. The server sends both and leaves out only `owner`.
  - The storm walk list gives `siteAddress` to `city.private` only, which means Owner/Admin (`server/canvass/walk-list.ts:312`; `app/pages/canvass/types.ts:144`). That is stricter than the drawer. The brief ties the phone to the drawer's rule.
- `building_index` has no street or address column (`db/migrations/022_building_index.sql:12-37`; no later `alter table building_index`). The only way to put doors in street order is `city_parcel.address` / `address_key`, found through `city_parcel_at(lng, lat)` (migration 151), with the house number and street word parsed as `drawer.ts:84` and `streetNameWord` do. That works only for doors with exactly one parcel and a non-empty address. Any other door has only its point.

## Frame (not `pg*`; the phone layout builds none of them)

`app/routes/_phone.tsx` is a bare `<Outlet/>`: it supplies no `sh*` key, no toast and no popup state. The page builds each key itself.

| key | live source |
|---|---|
| shPageOk, shPageDenied, shPermTitle, shPermText, shPermLink, shPermHref | page: ok for `canvass.record` (Owner/Admin, PM, Sales). Denied panel for the General contractor (403 from `/api/canvass/phone`). Crew are kept off by the route |
| shp, shx (`PGPROF`, `PGHELP`, `PGASK`), shScrim, shCloseBtn, shMenuKey | page popup state, as `app/shell/popups/values.ts` does for the office |
| shSideCls | "" (no side column on the phone) |
| Kit / Sheets / Popups / KitMap / KitPaper | `Sheets` draws P-100 (Do not knock) from `dnkBag()` (`building-drawer.ts:250`), whose `kitOffline` is fixed `false` at `:265`, so the phone must set it. `kitMapShow` is false |

## Page keys (38)

| key | board draws (sample) | live source | class |
|---|---|---|---|
| pgLic | "License on file through Dec 31" / "No peddler license on file" | phone `licence {onFile, expiresOn}`: "License on file through <Mon D>". With no answer read: "Peddler license: unknown", never "No … on file" | sourced |
| pgLicCls | `pg-lic` / `pg-lic is-none` | `is-none` only when read and not on file | sourced |
| pgOn | the "Up to date" pill | true only when online, the outbox and `held` are empty, and the last phone read succeeded. Otherwise false. Online with queued items, neither pill is drawn | sourced (conditional; see literals) |
| pgOff | the "Offline" pill, Save note disabled, "Saving a note needs a connection…" | client: `navigator.onLine` false or the last request failed on the network | sourced |
| pgSyncTog, pgSyncX | the pill toggles the banner | client | sourced |
| pgBan | the offline banner | `pgOff && pgSyncX`. Also needs the store open: if IndexedDB cannot open, nothing is saved on the phone and the banner's first sentence is false | sourced (conditional) |
| pgDnkAge | "Do-not-knock list last updated 10:05 am." | phone `asOf` of the stored answer, company zone: "Do-not-knock list last updated <time>." or "…: unknown." It is drawn only inside the banner (offline and expanded) | sourced |
| pgTryAgain | "Try again" | `sync()` then reload the phone answer | sourced |
| pgProf, pgHelpOpen | profile menu, help dialog | client popup state | sourced |
| pgWho | "Eli Vos · Sales" | viewer `name · roleName`. On a cold start with no signal, `_phone.tsx` reads no viewer and the brief's store holds none, so this key, `pgMeAria`, `pgInit` and the time zone have no offline source. Recommend that T1 put name, role words and zone in the phone answer, so T2 stores them | sourced (offline gap) |
| pgMeAria | "Eli Vos, profile menu" | viewer | sourced |
| pgInit | "EV" | viewer `initials` | sourced |
| pgAvStyle | `background:#EFE7FA;color:#5B1796` | no per-person colour is stored. Use the shell's fixed `AVATAR` (`app/shell/popups/rail.ts:72`) | sourced (fixed) |
| pgHelpRows | 7 rows (see below) | client words, changed where the design's are false | sourced (changed words) |
| pgMapAria | "Map of E 26th St from S Sycamore Ave eastward: 12 doors in street order, b-es-105 ringed." | "Map of today's <n> doors, <id> ringed." No street name, no "street order" | sourced (changed words) |
| pgMapSt | 5 street lines | no street geometry (none in `building_index`; tiles are not cached offline): `[]` | not drawn |
| pgMapAv | 7 avenue lines | same: `[]` | not drawn |
| pgMapStL | "E 25th St", "E 26th St", "E 27th St" | same: `[]` | not drawn |
| pgMapFp | footprint dots coloured by status, neighbours small | phone door points, scaled into the doors' box (plus the stored Do-not-knock points as small struck dots), coloured by latest status with queued results laid over. These come from the stored answer, so the strip shows with no signal | sourced |
| pgRingPos | ring on the open door | the open door's point in the same scale | sourced |
| pgMapCap | "E 26th St · ringed: b-es-105 · next door b-es-106" | "ringed: <id> · next door <id>" (no street) | sourced (changed words) |
| pgCnt | "Today: 14 doors · 3 interested · 1 inspection booked" | `doors` = phone doors count. `int`/`insp` = doors whose latest status is that result with a status time today (company zone), queued results included. "unknown" before a read, never 0. No recorder is in the answer, so this is not "by you". "1 doors" is the design's own plural | sourced (caveat) |
| pgStreet | "E 26th St from S Sycamore Ave eastward" | the phone answer has no territory or street name: "Your doors today", or "<street>" when every door has a site address on one street | sourced (changed words) |
| pgRows | 12 door rows (sub-table) | phone doors plus the store | sourced |
| pgD | the door sheet (sub-table) | phone, door, store and client | sourced |
| pgPrev, pgNext | previous and next door | client index in the door list | sourced |
| pgBackIn | "Come back on (optional)" input | **no come-back date on the server**: `canvass_event` has id, company_id, building_id, kind, status, note, assigned_to, idempotency_key, request_sha256, actor, at, seq (`024_canvass.sql:53-74`) and dnk_reason (`152_canvass_results.sql:38`). The event POST takes only kind, status, dnkReason, note and assignedTo (`server/canvass/routes.ts:287-345`). `pgD.back` stays false | not drawn |
| pgBackSave | "Save the date" | same | not drawn |
| pgNoteIn, pgNoteSave | note box, "Save note" | client draft. `noteProblem()` (`building-drawer.ts:30`), then `POST …/events {kind: "note"}` online only | sourced |
| pgDir | "Directions" | `directionsLinks(lat, lng)` from the stored point (coordinates only); `directionsUrl()` | sourced |
| pgLeadNow | "Start a lead for this door" | hand off to `leadTarget(id)` (`/map?building=<id>`), online only | sourced |
| pgAskText | "b-es-105 is recorded as Inspection booked. A new lead gets the pin at this building and the source Canvass." | "<id> is recorded as Inspection booked. Start a lead opens the map at this building." The "source Canvass" part is W10, which is out of scope | sourced (changed words) |
| pgAskNo, pgAskYes | "Not now", "Yes, start a lead" | client; Yes hands off as `pgLeadNow` does | sourced |

### `pgRows[]` sub-fields

| field | sample | live |
|---|---|---|
| label | "Building near E 26th St and S Spring Ave" | the City site address where P-101 shows it (all three phone roles), else "Residential building near 43.5xx, -96.7xx" (`primaryUse` when set), as `building-drawer.ts:188` |
| sub | "b-es-101 · Come back Mon Nov 16 · On this phone" | `<shortId> · <status words>` plus " · On this phone / Sending / Sent / Held" from the store. No come-back date |
| dot, cls, cur, next, pick | status dot, `is-dnk`, current, "Next door" tag | latest or queued status; `is-dnk` for Do not knock (stored or queued). The board strikes the door and keeps it in the list (`:174` and help row 2 say "struck"); the brief says a queued Do not knock "hides the door from the walk". Keep it struck; this is an **open question** for the coordinator; next = the first not_visited after the current door; `pick` = client |
| lead | "P-1046" tag | nothing links a door to a lead: always "" (not drawn) |

### `pgD` sub-fields

| field | sample | live |
|---|---|---|
| id, label | "b-es-105", "Building near …" | as `pgRows` |
| line | "b-es-105 · door 5 of 12 · Not visited · On this phone" | `<id> · door k of N · <status words>[ · <sync word>]` |
| dnk, dnkWhy | "Do not knock is permanent." / "Reason: Sign posted." | `dnk` from the latest or queued status. The reason comes from door `dnkReasonWords` when online, the queued reason when it was queued here, else "Reason: unknown." The Do-not-knock list holds ids and points only, so "not recorded" would be a false claim. Recommend T1 add `dnkReason` to the door rows |
| held, heldLine | "Held: no peddler license on file when it arrived. Interested was not counted." | store `held` item: the server's code and words (`peddler_licence_required`, `do_not_knock_permanent`, `dnk_reason_required`, `key_reused`, 403, 404) |
| ro, roLine | "Read only. Carson, Gabe and Eli record…" | false: the General contractor is refused the page (not drawn) |
| tilesOn, tiles | 7 result tiles | the recording roles, door not locked. Behaviours come from the domain's `CANVASS_RESULTS` (`packages/domain/src/canvass.ts:34`, pure) so the tiles work offline. A tile with `needsLicence` is off without a stored licence on file or past `expiresOn` |
| why | "A door result needs your peddler license on file." etc. | client words as the design's. "No signal. A result you tap is saved on this phone…" only when the store is open |
| back, backV, backErr, backBad, backDesc | come-back row | false / "" (no server field) |
| leadNow | Start a lead button | online, status inspection_booked recorded in this session, and no hand-off yet (client) |
| lead, leadHref | "Filed as P-1046 · Leads Open P-1046" | "" (no lead link from a door): not drawn |
| write, note, noteLen, noteErr, noteBad, noteDesc | note section | client draft. `write` = recording role and the door not locked |
| first, last | arrow disabled | client index |
| hist, histNone | "Interested · Eli Vos · Nov 14, 10:05 am"… / "No canvassing recorded here yet." | door `history`, through `historyLines()` (`building-drawer.ts:115`). It carries **company members' names** (`e.by`, `server/canvass/routes.ts:153`); these are not public data. The phone answer has no history: offline, use T2's cached copy, else one line "History: unknown with no signal." and `histNone` false. `histNone` is true only for a read, empty history |

### `pgHelpRows` (key, live words)

| row | design's "With no signal" | verdict |
|---|---|---|
| Door results | "Saved on this phone at once … On this phone, Sending, Sent or Held." | true once T2 is in |
| Do not knock | "Saved the same way, with its reason. … stays struck and takes no result." | true once T2 is in, if the door stays listed and struck (see `pgRows`; the brief's "hides" contradicts "stays struck") |
| Your peddler license | "Checked on this phone before a result is saved, and again when it arrives. … Held and not counted." | true (stored licence on the phone; the server checks at arrival) |
| Inspection booked | "The result is saved. The New lead sheet is offered when you are back online." | **false live**: there is no New lead sheet (a hand-off to `/map`). Use "Start a lead for this door is offered when you are back online." |
| A note you type | "Stays here until you can save it" | true only if the draft survives a reload. The brief's store has no draft store, so add one or say "Stays on this screen until you can save it" |
| The door list, the map strip and history | "Show what this phone last received" | the history part is true only if T2 caches each door's history; otherwise say "History needs a connection" |
| Directions | "Open in your maps app at the building's position" | true |

## Fixed literals (not keys) that would be false for live data

| literal | where | why | verdict |
|---|---|---|---|
| "East side" (the h1) | `Canvass-Phone.tsx:74` | a sample territory name; the phone answer has no territory | **HOLE: needs a re-pin** (`pgTitle`, e.g. "Today's doors") |
| "S Sycamore Ave" (map label) | `:141` | sample street; there is no street data | **HOLE: needs a re-pin** (or remove it from the design) |
| "12 doors in street order. A struck door is Do not knock." | `:174` | the count is sample, and street order holds only for doors with a site address | **HOLE: needs a re-pin** (`pgHint`) |
| "Times are Central." | `:339` | the company zone is `viewer.timeZone`, not always Central (CLAUDE.md: the move to Missoula, Mountain time). Precedents: Canvass `pgLicHint`, Dashboard `pgDatesSub` | **HOLE: needs a re-pin** (`pgTimesNote`) |
| `href="SignIn.dc.html"` (Sign out) | `:106` | a whole-board port keeps design links literal (`tools/port/template.mjs:207-217`; `hr()` applies to the shell blocks only). The redirect at `app/sample/design-link.tsx` exists in test builds only, so in production the href is a 404. A link to sign-in also ends no session. The office's answer is to catch the press (`app/shell/signout.ts:1-10`, `useSignOut`, `POST /api/auth/sign-out`). Field-Sales and Survey2-Crew share the link | **not a text hole**: a page-side click handler as `signout.ts` does (no re-pin; the PR 95 audit is about text nodes). The href stays a design file name for a new-tab open; a port change (route whole-board links through `hr()`) fixes that, and is optional |
| "Up to date" | `:83` | fixed words; true only under the `pgOn` condition above | keep (gated by `pgOn`) |
| "Offline. Door results are saved on this phone and sent when you are back online." | `:117` | false if IndexedDB cannot open | keep, gated by `pgBan` needing the store open |
| "Saving a note needs a connection. Your note stays here." | `:310` | "stays here" holds within the screen; after a reload, only with a draft store | keep if the draft is stored (T2); else a hole |
| "With no signal, … A typed note waits here until you can save it." (help) | `:405` | same | same |
| "No names, phones or emails here. " + `noteLen` + " of 1,000 characters." | `:293` | an instruction for the note box. `noteProblem()` refuses phones and emails but not names, and the history just below shows member names. A42b kept the same instruction in P-101 (`_shell/Sheets.tsx:347`, "No names, phones or emails.") and holed only the CSV's `pgCsvNever`. This run already holds `pgD.noteLen`, so a hole means re-pinning the whole run | keep as an instruction (A42b precedent). If Carson wants "No owner names, phones or emails", re-pin it as `pgNoteHint` |
| `aria-haspopup="dialog"` on "Start a lead for this door" and "Yes, start a lead" | `:274`, `:436` | live navigates to `/map` and opens no dialog | small attribute falsehood; keep, or fix in a design edit |
| "Filed as " / " · Leads " / "Open " | `:280-282` | drawn only when `pgD.lead` is set, and live never sets it | not drawn |
| "Come back on (optional)", placeholder "Mon Nov 16", "Save the date" | `:260-264` | drawn only when `pgD.back` is true, and it stays false | not drawn |
| "Do not knock is permanent.", "No canvassing recorded here yet.", "Start a lead for this door", "Directions", "History", "Try again", "Offline", "Help: what works offline", "What works offline", "On this phone" / "With no signal", "Start a lead for this door?", "Not now", "Yes, start a lead", "Today: … doors · … interested · … inspection booked" | various | true live, under the conditions above (`histNone` only for a read, empty history) | keep |

## Counts

- `v.pg*` keys: 38. **Sourced: 33** (8 of them with changed words or a condition: `pgOn`, `pgBan`, `pgHelpRows`, `pgMapAria`, `pgMapCap`, `pgCnt`, `pgStreet`, `pgAskText`). **Not drawn: 5** (`pgMapSt`, `pgMapAv`, `pgMapStL`, `pgBackIn`, `pgBackSave`). **Key holes: 0.**
- Sub-fields off: `pgRows[].lead`, `pgD.lead`/`leadHref`, `pgD.back*`, `pgD.ro`/`roLine`.
- Fixed-literal text holes (a re-pin under PR 95's rules, then `tests/unit/repin-text-nodes.test.ts`), 4 in all: the h1 "East side", "S Sycamore Ave", "12 doors in street order…", "Times are Central.". The Sign out `href` takes a page-side handler, not a re-pin. Conditional (no hole if T2 keeps a note draft and gates on the store): the two "note stays here" sentences. Optional: the note hint.
- Server facts behind the choices:
  - there is no come-back date column or field;
  - `building_index` has no street;
  - the phone answer (brief T1) has no history, no Do-not-knock reason, no recorder and no territory;
  - nothing links a door to a lead.
