# Brief: A22 screen, Tools: the Calendar tab and its rail mini popup

Project: Rooftec
Tier: L. A screen with the pixel and canvas gates, legal and money dates on screen, and per-role booking rights.
Skill stack: Screen build

## Goal
`/tools/cal` in the real app draws the design's `Tools` board, Calendar tab, from the A22 engine (`server/tools/calendar.ts`). That means:
- the week and day views of real events, and the legal and money chips;
- the event popover with the actions the engine supports;
- the event types, hours and booking contact from availability and the booking-contact store;
- the booking request lists with accept, decline and reschedule.

The rail's Calendar mini popup (P-10) shows the same events. `/tools` opens Calendar. The sample build draws exactly what it draws now.

## Why
Plan A22 (`docs/plan/rooftec-app-plan.md:1485`). The engine merged in PR 98 and the A21 screen (the Tools page pattern) in PR 110. A23's tabs follow on this page.

## The pattern (A21 screen, `docs/briefs/a21-notes-tasks-screen.md`)
- `app/pages/tools/values.ts` is a pure builder.
- `ToolsPage.tsx` holds the page, and `client.ts` is the one client that the page and the rail both use.
- `app/routes/tools.tsx` is the thin route.
- `LIVE_TOOLS` drives the tab strip, the default tool and the redirects.
- `tests/unit/tools-parity.test.ts` keeps `values.ts` and the design logic (`app/ui/legacy/Tools.logic.ts`) from drifting.
- `design/` and `app/ui/generated/` stay untouched unless a guard can only be met by a re-pin. Then stop and take it to the strike gate first.

## Decisions (coordinator, 2026-12-10, recommended readings)
- **Tabs and routes.**
  - `LIVE_TOOLS` becomes `["cal", "notes", "tasks"]`, so `/tools` opens Calendar.
  - `/tools/cal` no longer redirects. `/tools/inbox` and `/tools/stats` keep their redirects until A23.
- **The week.**
  - Weeks run Sunday to Saturday in the company's time zone, with "this week" and "next week" as the design draws them.
  - Today comes from the server's company day (the feed's range), never the browser clock before mount.
  - The page reads `GET /api/tools/calendar?from=&to=` for the shown week.
  - "Times are Central" comes from the company's zone name. A zone the page cannot name says the zone as stored.
- **Events.** Each event's `source` maps to the design's kinds and states:
  - `calendar` and `booking` are the design's appointment kinds: Roof inspection, Estimate review, Closeout walk, Install, Delivery and office.
  - `schedule` is the design's Install or Delivery: tentative draws as dashed, confirmed as solid, and cancelled is never drawn.
  - `visit` is the design's First visit.
  - A job number in a title gets the design's job-number styling.
  - `crewOverlap` adds the design's late or warning class and an aria note. It is a warning, never a block.
- **Chips.**
  - `chips` show on their day, as the design draws them: the clock chip opens the job's agreement for roles that read it, and is plain text for the General contractor.
  - `undated` chips do not go on a day. They show as one line under the week, for example "2 dates unknown", using the design's chip styling, and never on a guessed day.
  - No chip shows an amount.
- **The popover (PG-EV)** offers only what the engine supports:
  - on a `calendar` event: Reschedule (a change of day and time through `PATCH`), Cancel (reason required) and Confirm (tentative to confirmed), each gated by the role's right to that kind;
  - on `schedule`, `visit` and `booking` events: no actions, and a link to the job when there is one;
  - Arrived and Record visit: hidden. There is no engine for them, and they are an open item.
- **New appointment.**
  - If the shell's appointment sheet (P-20) is already live, it posts `POST /api/tools/events`.
  - If it is not, `pgCanAdd` is false and the button is not drawn, and this is an open item.
  - A role without `calendar.write` never sees it.
- **Types, hours, booking contact.**
  - Event types come from availability's type switches, with the toggle for `booking.settings` holders (the Owner or an Admin) only. Others see the list read-only.
  - The hours rows come from availability, falling back to business hours.
  - Notice hours and the daily cap read "Not set" when empty.
  - Copy booking contact calls `GET /api/tools/booking-contact`. On 409 `booking_contact_missing` the button shows the engine's reason and copies nothing.
- **Bookings.**
  - Upcoming, Pending and Past come from `GET /api/tools/bookings`.
  - Accept, Decline (reason sheet), Reschedule (a new time) and the done message apply to `booking.decide` holders. The General contractor gets the design's read-only line (`pgBkRo`).
  - "File as lead" is hidden. It is an open item from the engine.
  - With no booking requests (question 17: no intake), the lists draw the design's empty text.
- **First use.** An empty company draws the design's first-use state for the Calendar (`pgCalFirst`).
- **Rail P-10.** It shows today's and the next events from the same client. Its rows link to `/tools/cal`.
- **No sample data** in the live bundle (`client-bundle`, `design-leftovers`).

## Plan gate round 2 (2026-12-10): settled readings, which replace the Decisions above where they differ
- **Feed additions (engine, ticket 1).** `GET /api/tools/calendar` adds:
  - `today`: the company's day, YYYY-MM-DD;
  - `timeZone`: the company's IANA zone;
  - `hasAny`: whether the company has any Calendar event, schedule entry, visit or booking at all, whatever the range. An empty week is not first use;
  - `can`: `{ write, office, decide, settings }`, the viewer's booleans from `can()`;
  - `canEdit` on each `calendar` event: this viewer may change or cancel it, by its kind and job scope;
  - `crewOverlap` on `schedule` events.

  `GET /api/tools/bookings` adds the same `can`. A default range (no `from` or `to`) is this week, Sunday to Saturday, in the company's zone. The client never decides rights or today on its own. The e2e runs with a browser zone that is not the company's (for example `America/Denver` against a `America/Chicago` company), and times are drawn in the company's zone.
- **Words.** The client maps `chip.kind`, `event.kind` and the booking `eventType` to word keys in `en.json` and `es.json`. The server's English labels are not drawn.
  - The engine's `inspection` is drawn as "Roof inspection", or "Estimate review" when its booking `eventType` says so.
  - `office` is drawn as "Office".
  - `closeout` is drawn as "Closeout walk".
- **Sheets.** P-20 (appointment) and P-76 (move an install or delivery) are not live.
  - So New appointment (`pgCanAdd` false) and every Reschedule (popover and booking) are hidden, and listed for Carson.
  - Cancel and Decline use the live reason dialog (`app/kit/ReasonDialog.ts`, `useReasonDialog`).
  - Confirm and Accept need no sheet.
  - No Undo is shown for an action the engine cannot undo: accept, decline and cancel answer with a plain toast.
- **Chip links** go to the job page (`/projects/:id`), never the agreement. A chip is plain text without `project.read` (no `projectId` is sent then).
- **Upcoming and Past** in the bookings card are the viewer's visit-like events (`calendar` inspections and accepted bookings) from today forward, and from before today, read from the feed. Pending is the booking requests.
- **The booking contact in Settings.** The Company pane's booking contact field is drawn and saved like the support contact (`app/pages/settings/values.ts:210-231`; `hasBooking` from the store), through `PUT /api/tools/booking-contact` (Owner/Admin).
  - On Tools, the General contractor (no `booking.decide`) sees the copy control without the contact, as the design's read-only state.
  - Others see the stored text, or the engine's missing reason.
- **Pinned literals** (`Tools.tsx:210` "public booking page", `:248` "Central time · 15 min buffer", `:327` "1408 E Aspen Ridge Pl matches no job."):
  - each is hidden by its position in the pinned markup, the A21 review-round-2 method, wherever it would be drawn on the live page;
  - the zone line comes from `timeZone`, written in an existing hole if one exists, otherwise hidden;
  - a re-pin happens only through the strike gate. The P-10 markup is scanned the same way in ticket 4.
- **Main CI on `f999f2a`** was still running at the gate. It must be green before this pull request merges.

## Tickets (T1 and T2 in parallel, then T3, then T4)
0. **engine additions (T1):** `server/tools/calendar.ts` (`today`, `timeZone`, `hasAny`, `can`, `canEdit`, `crewOverlap` in the view, the default range); `tests/integration/a22-calendar.test.ts`.
1. **values:**
   - `app/pages/tools/values.ts` (Calendar keys, the week builder from the feed, types, hours, bookings);
   - `tests/unit/tools-values.test.ts` (empty and filled render of `Page(v)` with no sample strings; chips; undated; no amount);
   - `tests/unit/tools-parity.test.ts` (Calendar keys added).
2. **live page:**
   - `ToolsPage.tsx`, `client.ts` (calendar, events, bookings, availability, booking contact), `app/routes/tools.tsx`;
   - `public/words/*.json`;
   - `tests/unit/shell-links.test.ts`, `design-leftovers`, `port-isolation` as needed;
   - new `tests/e2e/a22-calendar.spec.ts`:
     - the Owner sees a seeded event and a chip on the right day;
     - adds or changes and cancels a Calendar event, if New appointment is live;
     - accepts a seeded booking request, and declines one with a reason;
     - "Copy booking contact" is refused with its reason when unset;
     - the General contractor sees the read-only booking line.
   - Update `tests/e2e/a21-tools.spec.ts` where it expects `/tools/cal` to redirect.
3. **rail:** P-10 live through `app/shell/popups/live.ts` and the A21 rail hook, with a unit test.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `words:check`, `port:check`, `secrets:check`, `licenses:check` and `constants:check` pass.
- [ ] `git diff --stat origin/main -- app/ui/generated design/` is empty, unless a re-pin was approved at the strike gate. `npm run sample:build` passes.
- [ ] The unit and e2e checks above pass.
- [ ] CI is green on one head: the pixel gate (the existing `tools-*` and `popup-*` pictures unchanged), the canvas checks and the database tests.

## Open items (not blocking)
- Arrived and Record visit on the popover have no engine.
- "File as lead" from a booking.
- New appointment, if P-20 is not live.
- The engine's open items: the General contractor's production-schedule writes, and booking text hidden from him.
