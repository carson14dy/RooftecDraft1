# Brief: A42, Canvass and the canvass phone (the MX4 work)

Project: Rooftec (porting from Storm Atlas)
Tier guess: L (public data on the canvass map, roles, offline storage on a phone)
Skill stack (DYT Brain, Skill stacks): Feature build, then Screen build
Status: outline, written 2026-12-10 with A41's brief. It is filled in after A41 part 1 merges, and passes its own plan gate.

## Carson's decisions (2026-12-10, word for word)
- 2026-12-10, Carson: "for the mapping I eventually plan on pulling information we have already from storm atlas my local app."
- 2026-12-10, Carson: "its still a work in progress but the property maps section is the most advanced we have got so far. so implement what you want from that into our plan instead of starting from scratch. It can be for mapping and canvassing."

Source of the port: `carson14dy/storm-atlas` `e969d5e` (Storm Atlas `6a338b0`). It is read only, with no submodule, dependency or runtime link. Each ported piece carries a header naming its source file and commit.

## Goal
The `Canvass` board and the canvass phone (`Canvass-Phone`) run on real data: campaigns, walk lists, door results and do-not-knock. The building drawer follows A41's role rule. `CanvassPanel.tsx` and `CanvassSection.tsx` retire.

## Depends on
- A41: the layer seam, the drawer and the live map page.
- A8b: the phone layout.

## Candidates from Storm Atlas (to be confirmed by reading the files at the plan gate)
- **The storm-lead score as named parts** (`storm_leads.py:102-124`): hail at the address, the roof-permit age before or after the storm, and "no roof permit on file since …". The tiers are A at 55 and over and B at 40 and over.
  - The weights are Storm Atlas's numbers. They enter `docs/spec/constants.md` as lines marked "from Storm Atlas, for Carson to confirm" before any code reads them.
  - A permit-based part reads only Roof-tagged rows, as roof age does, and is labelled "inferred".
- **Walk-list order** (`storm_leads.py:451`): score, then hail, then address.
- **The stage and campaign words** (`data/canvass-map.js:6`, `data/map-campaign.js:46`): mapped onto Rooftec's signed door results (W19) rather than replacing them.
- **Storm lead to canvass row** (`data/storm-leads.js:188-208`): the source "Storm opportunity" and the storm day kept on the row (W10).
- **Campaign outline validity and the service-area check** (`data/canvass-map.js:27`).

## Hard rules (plan A42 and the CLAUDE.md public-data rules)
- The canvass tables hold no owner, phone, email or occupancy column.
- What the phone keeps for use with no signal holds no owner name.
- No list is built from owner names. No door result calls or texts anyone.
- Do-not-knock is permanent.
- A door result needs a current peddler licence.
- The assignment cap is 500.
- Canvass is read only for the General contractor, and the canvass phone is not offered to him.

## Acceptance checks (draft)
- [ ] Re-pointed `tests/integration/mx4-canvass.test.ts` and `tests/e2e/mx4-canvass.spec.ts` pass.
- [ ] The score's unit tests use worked figures. An unknown hail size or an unsearched permit source stays unknown, never zero.
- [ ] Both artboards meet "screen done" under the PR 95 pixel rules.
