## 2026-12-15: Areas 6, Carson's answers on the Missoula open items

Task record: [docs/tasks/areas6-missoula-answers.md](../tasks/areas6-missoula-answers.md). Branch `claude/areas6-missoula-answers`, pull request 273. No migration.

Carson, 2026-12-15, answered the coordinator's four recommended answers with "Use recommended answers".

### What changed
- **Storm-day words name the area's zone.** Carson, 2026-12-15: the Maps "Storm day" sentence names the area's own zone; Missoula reads Mountain time, Sioux Falls keeps "Sioux Falls time" (recommended answer approved).
  - `app/pages/maps/day-words.ts` (new, pure): `stormDayWords(area)` gives the board's own sentence for no area or the `us-sd-sioux-falls` region. For any other area it gives "A storm day runs from about H am to H am <Zone> time and is named for the day it starts." Here H is 12:00 UTC in the zone's standard time, the way the Sioux Falls sentence reads CST. Missoula's H is 5 (Mountain). The zones with a sentence are Eastern, Central, Mountain, Pacific, Alaska and Hawaii-Aleutian.
  - A zone that is missing, invalid or has no row reads "A storm day runs from 12:00 to 12:00 UTC and is named for the day it starts.", which is always true. Sioux Falls time is never named for another area.
  - `app/pages/maps/MapsPage.tsx` swaps that one text in the board's tree (`areaDayWords`, the `dropBlankQuotes` pattern), reading the area from `useCurrentArea()`.
  - The generated board and the design are not edited. With no area or Sioux Falls the tree is returned unchanged (the same object), so the drawn page and its pixel references stay at 0 different pixels.
  - `public/words/en.json` and `es.json`: seven `app.storm-day-runs-*` rows, mid-file beside the board's row, so the shell's lookup turns each sentence into Español. For Missoula it reads "hora de las montañas".
  - `docs/plan/map-toolbar-spec.md` S0 names the rule.
- **Missoula permit statuses (A60d open item, A60e open item, Montana item 6).** Carson, 2026-12-15: only a status of exactly "Issued" or "Finaled" (what A60e built); "Final" and other words are refused (recommended answer approved). **Superseded by areas 6b (Carson, 2026-12-15, recommended answer approved):** roof age for a City of Missoula row counts "Final" or "Finaled", dated by RecordStatusDate, a Roofing row tagged Roof; the job permit lookup still maps "Final" to no state ([areas 6b change note](2026-12-15-areas6b-missoula-final-permit.md)).
  - As built: the job's permit lookup maps Issued to Pulled and Finaled to Completed (`cityStatusToState`). Roof age counts Finaled only (`isCompletedWork`), the more protective reading, since Issued is not completed work. Letter case and surrounding spaces are ignored.
  - No behaviour change. `tests/unit/areas6-missoula-statuses.test.ts` pins it.
  - The A60d "Final counts" recommendation is withdrawn in `permits-lead-source.md` and `docs/tasks/A60d.md`.
  - Consequence: the City of Missoula layer reads "Final", so Missoula roof age stays unknown and a Missoula row is entered by hand.
- **CLK-1.** Carson, 2026-12-15: CLK-1 (the company clock) stays America/Chicago until counsel confirms the Montana rules; each job's own dates keep using the job's zone as built (recommended answer approved). Record only: `constants.md` and the code are unchanged.
- **Missoula re-roof permits, researched, not built.** Carson, 2026-12-15: research, do not build (recommended answer approved). `permits-lead-source.md` has a new section, "Missoula re-roof permits", with each source, the text relied on and the date it was read (2026-12-15):
  - The City of Missoula requires a permit for a re-roof (MMC 15.32.010(A); a "Roofing" permit type). A minor patch is exempt on the City's storm page.
  - Missoula County requires one outside city limits (a re-roof-only permit).
  - The state program does not cover houses of fewer than five units (MCA 50-60-102).
  - Points marked "confirm with the City" or the County: whether the small-repair threshold applies beyond storm damage, the current fee, any County small-repair threshold, and the County adoption resolution.
  - No rule, clock, roof-age logic or "Permit required" default changed.

### Choices made for Carson
- The storm-day hour is the zone's standard-time hour (Missoula "about 5 am"), consistent with the Sioux Falls sentence's 6 am CST. The summer hour is one later. This is listed as an open question in [open-items.md](../plan/open-items.md).
- A Central-zone area that is not Sioux Falls reads "Central time", not "Sioux Falls time".

### Checks
See the task record.
