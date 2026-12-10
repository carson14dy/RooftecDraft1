# Brief: A29 screen — Project: lead, the New lead sheet and Log a call

Project: Rooftec
Tier: L (role views, many tickets, an engine PR)
Skill stack: Screen port

## Goal
The lead step of a job draws the generated `Project-Lead` board in the project frame from live data. The shell's New menu opens the New lead sheet (P-15) and Log a call (P-17). This retires `app/routes/project-new.tsx` and `app/components/NewLeadForm.tsx`.

## Why
Plan row A29 (`docs/plan/rooftec-app-plan.md:1635-1641`). The engine merged in PR 97 (migrations 057 and 058). The same method as A28 and A30 applies: a minimal re-pin, a pure bag with a parity test against the design logic, a hydration test, and `may` flags decided by the server.

## Decisions (coordinator, 2026-12-10; the advisor was unavailable, so these are recorded readings for Carson to overrule)
1. **Engine PR (T0, off main, its own branch).** It is kept small:
   - **G1, dropped at the engine's done gate (coordinator, 2026-12-10):** withholding typed text from the General contractor on a job not his would remove what the plan lets him read (line 271, row 282) and what main serves today. It is a question for Carson in `docs/plan/open-items.md`. It was first proposed as: the General contractor reads no call notes on a job that is not his. Call notes are typed sentences, and plan row 299 keeps typed threads from him because they can carry an amount. Contact details stay readable: plan row 282 gives him read on the lead, and row 299 gives him each customer's contact details.
   - **G2:** a `may` block on `GET /projects/:id`.
   - **G3:** names instead of member ids: calls, the consent recorder, the language history and arrived-by.
   - **G5:** the seller's name for "Lead from".
   - **Held, not drawn live, each an open item:**
     - G4: speed to lead.
     - G6: changing the lead source after create.
     - G7: editing a contact.
     - G8: logging a text or email, or an inbound contact. Log a call offers Call only.
     - G9: the visit kind and visit outcomes.
     - G10: an area-only lead, "Sent by" and the storm day.
     - G11: Keep separate, and lifting an opt-out.
2. **Re-pin.** It is minimal: `pgAsOfText`, `pgLogAsOfText`, `pgStaleText`, and the storm lines `pgStHitB`, `pgStHitT` and `pgStRadarT`, which a live branch can draw. The "Carson" copy stays, following A28's precedent. There is no `_Shell` re-pin.
3. **Legacy logic stays**, as in A27a, A30 and A49.
4. **Old map (option a).** `app/routes/map.tsx` hands off to the office with `/pipeline?new=lead&lat=…&lng=…&building=…`, and the office opens P-15 prefilled. `NewLeadForm.tsx` is retired as the plan says.
5. **"Lead from" for Sales and the Project manager** reads Owner/Admin only on the server, though the design draws it for everyone (open item 285). Held to the server's rule.
6. **Sales changing the language on his own jobs:** not built, per the 2026-12-09 decision (open item 286). It is a parity difference.
7. **Text and Email:** the buttons show the consent state. Sending is held, because the kit's MSG sender is not live.
8. **Offline New lead:** held. The sheet says it needs a connection.
9. **Stacking:** A30's PR 130 edits the same lines in `ProjectFrame.tsx`, `links.ts`, `routes.ts`, the words files and `client-bundle.test.ts`. Whichever merges second merges main once and keeps both.

## Tickets
- T0: the engine (above).
- T1: re-pin and port.
- T2: bag, words, data, parity and hydration.
- T3: the page and route (the frame's lead step).
- T4: writes.
- T5: the New lead and Log a call sheets through the New menu.
- T6: retire the old screens, re-point the tests, and the e2e.

## Acceptance checks
- [ ] typecheck, `npm test`, words, port, constants, client-bundle and `draft:check:prod`.
- [ ] Re-pointed t6, t7 and mx2 behaviour:
  - `t6-property.spec.ts` and `mx2-map.spec.ts` go through P-15;
  - the integration tests stay unchanged.
- [ ] Duplicate warning while typing.
- [ ] Text is offered only with consent.
- [ ] Create-or-open stays idempotent: a double Create makes one job.
- [ ] The page is read-only for Jaran. G1 was dropped (see decision 1), so he reads calls and notes as main serves them today.
- [ ] Nobody but the Owner or an Admin changes "Lead from".
- [ ] CI: the pixel gate (`page-lead-*`, `sales-new-lead-390x844`), the canvas checks and the full suites.
- [ ] "Screen done" clauses recorded as passed or not run.

## Found while building (coordinator, 2026-12-10)
- **Sales cannot work a lead on main.** Logging a call, booking or changing a visit and recording an outcome all need `project.manage`. Sales get no level from the Pipeline area's "own" cell (`packages/domain/src/access.ts` `cellLevel`; A15's reading), so the A29 engine's `may.manage` is false for Sales. The Lead screen follows the server, which means Gabe and Eli read the page with the read-only banner.
  - The design's role table has Sales "own" on Pipeline and "do" on Leads, and the plan says "Sales create leads" (1.4).
  - **Question for Carson:** may Sales log calls, book and change visits and record outcomes on their own jobs? Recommended: yes, on their own jobs only (sold or accountable), through the same own-job rule A15 uses for quotes. It is a role widening, so it waits for his answer.
- **View-as:** `may` answers for the viewed person, while every write is refused while viewing. The page reads "viewing" from the office session and draws no action controls then.
