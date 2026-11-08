# Task record: MX0, the map and storm expansion plan

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Carson's "Build the Rooftec storm and property map" request (2026-11-08), first bounded task: inspect the repository, research sources and competitors, write the feature matrix, source review, sequencing and roof-age reconciliation |
| Approved | Carson DeYoung, 2026-11-08, in this session |
| Goal | One addendum that says what works, what can be built now on permitted data, what needs Carson's decision, and in what order, without changing the five-job pilot |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wrvNtPPgs7psNcyfeS |
| Model and effort | Model not written here: this environment keeps model identifiers out of repository files, and the session page shows it. Effort: not measured |
| Branch | claude/stoic-hawking-1533gk, from main at d3968ef (PR 23 merged) |

## How it was done

- **Three research passes ran in parallel:**
  - the repository's own rules: plan, specs, ledger, data model, T7 path, milestones;
  - building and address sources, from licence files, service metadata and named-field count queries;
  - NOAA weather sources and the two competitors' public pages.
- **The session head checked the facts the plan rests on:**
  - the plan lines on scope (176, 323, 373, 758, 1390) and the ledger rows;
  - the absence of any 10-year roof decision in the repository and its history;
  - an SPC daily file holding the 2026-04-13 Sioux Falls hail reports;
  - the MRMS archive starting on 2020-10-15 (the files of 2020-10-10 are absent);
  - the USA Structures residential count in the city box (62,949, by a count-only query on `OCC_CLS`) and its CC BY 4.0 licence text.
- **The MRMS decode was proved.** A plain TypeScript reader of the GRIB2 PNG packing read the 24 hours ending 2025-07-10 12Z in about 0.2 s. It gave a Sioux Falls peak of 34.4 mm (1.35 in) at 43.545, −96.805, with 24 cells at or above 1 in inside the city box. This matched the weather research's independent read. The reader ships with MX3, not here.
- **Design:** Carson's template 9 (Productivity, Cream) and template 3 (Maps) were read from PR 24's branch, which another session is driving.

## What changed

- **`docs/plan/map-storm-expansion.md`** (new): the addendum. It covers:
  - the scope changes Carson made today: canvassing is in, storm layers and storm history are in contractor screens, radar estimates are allowed with labels, and LP3 is 10 years;
  - the rules kept;
  - the feature matrix against HailTrace, Hail Recon and the plan;
  - the sources reviewed;
  - the reconciled roof-age rule;
  - the design references;
  - the MX0–MX5 sequencing beside the pilot;
  - ten decisions for Carson.
  Carson's mid-task request for a full-screen button is in the matrix and in MX2.
- **`docs/research/source-rights-ledger.md`:** rows for USA Structures, Microsoft Global ML footprints, the NAD, OpenAddresses, TIGER address ranges and SPC reports.
- **`docs/spec/permits-lead-source.md`:** open items 3 and 5 now record the 10-year threshold and the reconciled second signal.
- **`docs/correspondence/city-gis-rights-inquiry-DRAFT.md`:** question 15a asks whether the City's addresses and footprints, already republished by the NAD (public domain) and by Esri Community Maps (CC BY 4.0), may be reused on those terms. The letter stays unsent; Carson sends it.
- **CHANGELOG.md, CURRENT_STATE.md:** Carson's decisions of 2026-11-08 and the MX track.
- **Not changed:** code, migrations, fixtures, constants and the plan file itself (revision 19 stays the active plan; the addendum names each row it changes).

## Checks

| Check | Result |
|---|---|
| Secret scan (494 tracked files), licence check (147 production packages, 1 vendored file, no copyleft), constants check | Pass |
| Exit lines | None changes. The addendum records scope; no test is affected |

## Open items for Carson

The ten decisions in [map-storm-expansion.md §9](../plan/map-storm-expansion.md#9-decisions-for-carson), most of all:
- the building source (USA Structures, CC BY 4.0, no addresses);
- the City letter;
- who may canvass;
- the canvass statuses;
- the radar hail bins.

## Time and cost

| Field | Value |
|---|---|
| Wall clock | About 16:05 UTC (Carson's request; first measured marker 16:12 UTC) to 16:37 UTC: research, checks and the addendum. The research ran in parallel: the repository pass 3.7 min, weather and competitors 9.6 min, buildings and addresses 21.1 min |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | Not measured; Carson to fill in from usage |
