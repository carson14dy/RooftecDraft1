# Brief: Sample 2b, the Sample Court cul-de-sac

Project: Rooftec
Tier: L (a migration on the shared building index, `sample_purge`, map and canvass readers)
Skill stack: Feature build

## Goal
**Add sample job** makes a whole fictional cul-de-sac, **Sample Court** in west Missoula: twelve homes built from sample 1's `fixtures/sample-missoula/culdesac/`.
- Lot 7 is the main full-replacement job: sample 1's house, moved from 409 Woodford St.
- The other eleven are sample neighbours at different stages, so the Map, Canvass, Leads and job screens have data to try.

**Remove** takes out all twelve and nothing else.

## Why
Carson, 2026-12-15 (through the coordinator): "i want you to create an entire culdesac of different generated homes of about 12 in a neighborhood size and shape like the picture. of your own generated homes."

## Fixed facts (checked 2026-12-15 22:06 UTC; counts and IDs only, no owner field read)
- **Place.** The field block -114.0835,46.8980 to -114.0785,46.9010 lies within the City of Missoula's limits (`City_Limits_mso`, envelope "within").
  - It holds no City address point; the nearest is about 412 m away.
  - `USA_Structures_View` has no structure within a 500 m box centred on 46.8995, -114.081.
  - **Re-check on the twelve final lot points (2026-12-16 01:22 UTC).** Their envelope, -114.081709,46.898084 to -114.080291,46.900086, lies within the city limits, holds 0 City address points and 0 structures.
  - It is one large private parcel. So no sample property or sample building may join a parcel, an owner on record or a permit.
- **Layout.** Scene metres from the manifest (x east, y north) are anchored at the cul-de-sac's mouth, 46.89825, -114.0810, with north up. The bulb sits about 160 m north, inside the block.
- **Addresses.** Lot n is `1nn Sample Ct, Missoula, MT 59808` (101 to 112). The house numbers are fictional and the street name reads as a sample.
- **People.** All fictional: names like "Pat Sample", phones only in 406-555-0100..0199, emails only @example.com.
- **Montana.** MTR-1 to MTR-5 are unset. No neighbour can reach an executed agreement, so "signed", "in production" and "completed" stop at the quote and say held (`rule_set_unknown`). Nothing is invented.

## Stages (lot: style, roof → stage)
| Lot | Home | Stage the sample shows |
|---|---|---|
| 1 | ranch, good | Not visited (building only) |
| 2 | split-level, aged | Knocked, no answer |
| 3 | two-story, new roof | Not interested |
| 4 | ranch, aged | Interested: a lead |
| 5 | raised ranch, worn | Inspection booked (calendar) |
| 6 | ranch, **terracotta**, 1963, worn | Inspected with storm damage (the older terracotta roof) |
| 7 | **main job** (sample 1's house) | Full replacement, every reachable step (PR 277's chain) |
| 8 | two-story, good | Quoted (draft quote) |
| 9 | ranch, aged | Signed: held at the quote (`rule_set_unknown`) |
| 10 | split-level, good | In production: held at the quote |
| 11 | ranch, worn | Come back later |
| 12 | two-story, new roof | Completed: held at the quote |

## Design
1. **Migration 311.**
   - `building_index.sample`: set at insert from `rooftec_sample.add`, and never changed afterwards (the 310 pattern).
   - `sample_purge()` is redefined to also seed the sample `building_index` rows, installation-wide like `storm_report`. Their canvass rows go with them as foreign-key descendants.
2. **Buildings through the importer's own write path.**
   - Export the insert step of `server/buildings/import.ts` and use it inside a transaction with `rooftec_sample.add` on. Never use `importStructures`' box-and-gone sweep for the sample.
   - Real imports never mark a sample row gone and never touch one.
   - Footprints are the lot's house rectangle, from its style and `facingDegrees`.
3. **Readers skip sample buildings.** The drawer, the building detail, the walk list and the canvass routes skip parcel, owner and permit joins for a sample building, as they already do for a sample property.
4. **Canvass and stages go through the real API.**
   - Canvass statuses: `POST /api/canvass/buildings/:id/events`.
   - Leads: `POST /api/projects`.
   - Inspection booking: `POST /api/tools/calendar/events`.
   - Inspection findings, the studio import from each lot's `house.rooftec.json`, and the draft quote follow the main job's chain.
   - Each step answers added, held with its reason, or waiting.
5. **Photos.** Each lot's `front.jpg` goes up now; the 8 rig photos per home follow once #295 is on main.
6. **Bundling.** The cul-de-sac files ride in the server build like the house. `.dockerignore` lets in `fixtures/sample-missoula/culdesac/`.
7. **Remove** deletes the twelve properties, jobs, buildings, canvass rows, photos and history, and nothing else.

## Plan-gate changes (advisor, 2026-12-16)
1. **Tag inheritance.** A property made on a sample building is sample; a project on a sample property is sample. In `createOrOpenProject` the server sets `rooftec_sample.add` when the target building or property is sample, so the contact is tagged too. A lead Carson makes on a Sample Court pin, with no header, is therefore a sample: it cannot send and Remove takes it. This also closes open item 19.
2. **Canvass licence.**
   - Knock statuses need the canvasser's peddler licence on file (`server/canvass/routes.ts:100-110`). If none is on file, those lots are held with that reason.
   - A licence is never entered for the sample.
3. **Sample storms pair with sample places** (`r.sample = b.sample`) in the walk list, canvass selection, drawer and watched ring. The sample storm moves to Sample Court.
4. **Add is resumable per lot**, keyed by address, and reports per lot.
   - Photos load lazily (a non-eager glob).
   - Check the request timeout against a timed run.
5. **Buildings.**
   - `building_index.source` gains `sample`, with its own release label and the Missoula region.
   - The importer's gone sweep skips sample rows.
   - `sample_purge()` keeps its pinned search path and its grants when redefined.
6. **Further checks:**
   - A calendar booking for a sample job notifies no one outside.
   - Sample canvass events stay out of knock and conversion counts unless included.
   - The page says map tiles may show the pins for up to an hour after Remove.
   - Lots 8, 9, 10 and 12 all end as the same unknown-total draft, and the report says so.

## Acceptance checks
- [ ] `npm run typecheck` and `npm test` pass
- [ ] Integration:
  - Add makes 12 sample buildings and 11 more sample properties at their stages.
  - A second Add changes nothing.
  - Remove leaves every table as before.
  - A real buildings import neither marks gone nor touches a sample building.
  - A sample building shows no parcel, owner or permit.
  - Nothing sends.
- [ ] The e2e smoke adds the sample. Sample Court shows in the canvass walk list and the Index, and the main job's tabs open with SAMPLE.
- [ ] CI is green on the PR head with main merged in.
