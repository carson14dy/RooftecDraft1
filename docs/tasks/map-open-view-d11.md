# Task record: the map opens around the device's location, and a filed storm opportunity pays like canvassing (Draft 1)

This is the G7 record. It gives measured values only; anything not measured says so.

| Field | Value |
|---|---|
| Task | Open the Maps page around the device's location at Google Maps' "your location" distance, or around the company's location when location is not allowed (MAP-1), and count a filed storm opportunity like a canvassing lead (D11), in the "Rooftec Draft 1" artifact |
| Approved | Carson DeYoung, 2026-11-30, sent from another of his chats: "I want to map to default open to a specific distance from your location. Or if you don't allow location on the device. The location of the company."; "I want the distance to be the same as Google Maps"; and on D11, "It's the same as a canvassing lead. Company leads will be less." All are in the decision register, part G. On 2026-12-07 he said to resume the work in a lead-builder, scout-swarm and advisor workflow |
| Goal | The map opens on the person's own area, never waits on the browser, never stores or sends a position, and falls back to the company cleanly in every case where location is not available. A storm opportunity filed by Sales is COM-4 and one filed by anyone else is COM-3 |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wrbMegTri3keyk1CGW |
| Branch | claude/festive-volta-tbryc3 (draft PR 61; PR 34 merged before it) |

## What was built

- **MAP-1** is a new row in `docs/spec/constants.md`: zoom 15, Google Maps' "your location" view matched by eye. Google does not publish the number, so the value is marked "(unchecked)" and stays adjustable. `OPEN_ZOOM` in `app/map/zoom-bands.ts` holds the same number, and a test keeps the two equal. Zoom 15 is in the District band.
- **The opening order** is in `app/map/open-view.ts`, a pure function:
  1. a link naming a pin (`#property=P-…`);
  2. the device, when its answer is inside the stored area;
  3. the company's building, read at run time from the packed jobs, so no coordinate is in code;
  4. the whole city, only when the company's job is not packed.

  The first three open at zoom 15.
- **Asking the browser** (in `draft/live-maps.ts`):
  - The map is drawn at once at the company, or at the linked pin. The browser is asked once, after the map is ready, with a 10 s timeout and a 5-minute cached answer. Nothing waits on it.
  - No request is made when the browser has no geolocation, the frame's permissions policy bars it (the artifact's frame), the Permissions answer is "denied", or a link names a pin.
  - A refusal, an error or a timeout opens at the company with no message, no toast and no log. Locate me keeps its pinned dialog and off line.
  - A device outside the stored area is ignored, so the map's bounds never clamp it to an edge.
  - An answer moves the map only if the person has not moved it. A resize and the board's own moves do not count as the person's. Otherwise only the dot shows.
  - Only flags are kept, never coordinates: nothing goes into the address, the page state, storage or a request.
- **A picked place wins:** opening a building's or a job's card counts as the person picking a place, so a late answer shows only the dot.
- **Reset** returns to the opening view. **Locate me** zooms to at least 15 (it was 14); its flow and words are as pinned.
- **D11:** the draft's own "Lead from: not set" line is removed. The pinned role rule decides: a Sales person filing a storm opportunity gets "Lead from: found by you. The Owner or an Admin can change this." (COM-4, 20%); anyone else gets "Lead from: company lead." (COM-3, 12%). No words change.
- **The smoke** has a new opening-view step with six cases:
  - A, desktop, location allowed;
  - B, phone, location allowed;
  - C, location refused, on desktop and phone;
  - D, a device outside the area;
  - E, a link to a pin;
  - F, a cross-origin frame without `allow="geolocation"`, as in the artifact.

## Files

- **New:** `app/map/open-view.ts` and `tests/unit/open-view.test.ts`.
- **Changed:**
  - `app/map/zoom-bands.ts`;
  - `draft/live-maps.ts` and `draft/smoke.mjs`;
  - `tests/unit/live-maps-logic.test.ts`: the D11 test is replaced, and 17 opening-view tests are added;
  - `docs/spec/constants.md`: the MAP-1 row.
- **Docs:** CHANGELOG.md, CURRENT_STATE.md, dated pointers on the toolbar spec's B5 and O11 rows, and the D11 and opening-view lines of the pins record marked decided.
- **Not changed:** generated, legacy and canvas files; golden fixtures; the server and migrations; the engine `app/map/live-map.ts`; no dependency added.

## Reviews and fixes

One workflow ran in the shape Carson asked for on 2026-12-07:
1. scouts on the view, the company's place and the rules;
2. an advisor's plan;
3. the build, tests first, seen failing before the code;
4. a code audit and a browser audit;
5. a fix round;
6. an advisor's done review;
7. a final fix.

| Round | Found | Result |
|---|---|---|
| Build smoke | 2: a resize counted as the person moving the map, which blocked the late move; a frame barred by policy logged a console violation | Both fixed in the build: a move now counts only when the map ends somewhere other than where the board put it, and the policy is read first |
| Browser audit | 24 criteria; 23 passed | The one not met is the MT5 phone layout (the map is a box above the credit lines), unchanged by this task. Not a defect |
| Code audit | Wrote no report | The fix round read the whole diff itself and ran five more browser cases (a late answer, a resize before it, a zoom before it, 1,100 px and 700 px windows): no defect |
| Done review | Verdict "ready"; one optional nit | Before the first view arrives, the zoom fell back to 15 while the band still fell back to Town. There was no visible effect. Fixed anyway in 7c11568: both now fall back to District |
| My code audit, after the workflow (two auditors, each finding checked by an advisor told to refute it) | 2 claimed, 1 confirmed | Confirmed: on a desktop, a person who opened a building's or a job's card before a slow location answer arrived was pulled away to the device, leaving the card on a building off screen. Fixed: opening a card counts as picking a place, and an open card also blocks the late move. Two tests failed on the old code and pass now. Refuted: the map's viewport centre in page memory can equal the device position, but it goes to no address, storage or request |

## Checks

| Check | Result |
|---|---|
| The workflow's final run, in order | tsc exit 0; vitest 110 files, 1,913 passed, 5 skipped; port:check 110 files match; licences current (182 packages, no copyleft); secrets 1,313 files clean; constants match (0.5, rules pack 0.1); draft:check passed (207 files, 28.80 MB) |
| Maps smoke (`node draft/smoke.mjs --no-links Maps`) | passed in 9 min 20 s: 117 of 117 clickables, 0 page errors, 0 outside requests, the opening view A to F in 25 s, and the MT5 phone, storm tools, pins and filled-page steps |
| Before the commit (cd2deb5) | secrets 1,315 files clean; constants match |
| My run on the final tree (edf118f), in order | tsc exit 0; vitest 110 files, 1,915 passed, 5 skipped; port:check 110 files match; licences current (182 packages); secrets 1,316 files clean; constants match; draft:check passed (207 files, 28.80 MB); Maps smoke passed in 535 s, the opening view A to F in 23 s, 0 page errors, 0 outside requests |
| Published | "Rooftec Draft 1" version 11 on 2026-12-07; the file list (208 = 207 + the landing page) and the hashes checked against the build |
| CI on PR 61 | running on edf118f when this was written; Checks (Node 26) and the pixel gate had passed |

## Effort

| Field | Value |
|---|---|
| Wall clock | The workflow ran from 00:47 to after 02:23 UTC on 2026-12-07, with 10 agents |
| Provider wait | not measured |
| User wait | not measured |
| Cost | not measured; Carson covers his own model usage, and nothing was bought. No host was contacted for location: the browser answers it, and the smoke emulates it |

## Open

- Zoom 15 is a by-eye match to Google Maps (MAP-1, unchecked). Changing it is one number in constants.md and `OPEN_ZOOM`.
- A `#storms=<day>` link also opens at the device or the company at zoom 15, so that day's reports may be outside the first view.
- A late "Allow" after the person has moved the map shows the dot and leaves the map where it is.
- A device outside the stored area opens at the company.
- A storm opportunity the Owner files is a company lead (COM-3). The Owner or an Admin can change "Lead from", as the pinned line says.
- The engine's `home()` (the city view) is now used only as the last resort.
- A real-device test of the location prompt on a phone is still to do.
