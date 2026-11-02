# CURRENT_STATE

_Short status note required by plan v16 Section 3. Keep it brief; history lives in git._

## Workspace (verified 2026-11-02 UTC)
- Repository: `carson14dy/SiouxFallsApp` (GitHub, **public** at time of writing; decision G2 asks Carson to make it private).
- Branch: `claude/confident-dijkstra-f8cys5`, draft PR #1 open against `main` (`39adaf8 Initial commit`).
- Prior content: a one-line stub `README.md`. No application code, mock, tests, CI or CLAUDE.md existed, and none was added.
- The approved static mock referenced by the plan is **not** in this repository (gap G3; `docs/design/README.md`).

## Approved task in this session
Carson's instruction (Slack `#sioux-falls-app` plus this session): set the project up on GitHub from the plan, then plan and research more before any build, and report what to improve and which decisions can be finished. Carson added mid-session: MERK is the Montana-based company name and the pilot is in Sioux Falls; drafting by writer agents with every draft verified by the reviewer before it is posted.

This session therefore: stored the plan verbatim; ran source, provider, competitor, regulatory and cost research with independent re-verification; ran a five-lens plan critique with three-judge review of every finding; ran a three-way stack panel; ran the plan's Section 3 coverage investigation on five real Sioux Falls properties; and wrote the documents below. No application code was written, no account was created, no terms gate was accepted, no publisher was contacted, no payment or message was sent.

## Changed paths
- `README.md`, `CURRENT_STATE.md`
- `docs/reference/MERK-Claude-Build-Plan-v16.txt` (verbatim plan)
- `docs/plan-review.md` (main deliverable: what to improve, which decisions can be finished)
- `docs/decisions/decision-register.md` (decisions 1-24 plus gaps G1-G18, with session evidence)
- `docs/research/source-rights-ledger.md` (every source row filled from reviewed research)
- `docs/research/`: `stack-options.md`, `roles-and-competitors.md`, `providers.md`, `weather.md`, `regulatory-tax.md`, `devops-cost.md`, `map-imagery-terrain.md`, `city-permits.md`, `county.md`, `screening-geometry.md`
- `docs/sioux-falls-coverage-note.md` (plan Section 3 output, five properties)
- `docs/design/README.md` (missing-mock dependency)

## Checks
- **Passed:** every quoted price, statute, count, field name and terms clause in each research document was checked by the reviewer to appear in the research or verifier JSON before commit; the plan's six November 1 permit figures reproduced exactly on the City GIS snapshot (latest dates 2026-10-27); all five coverage cases re-ran their key queries with no numeric discrepancy; residential addresses in committed files are block-level only; no owner, applicant or contractor data was recorded.
- **Failed:** none that stand. Two verifier verdicts (providers RC-15 and RC-35) wrongly treated South Dakota law as non-presumptive because the company is Montana-based; both were rejected by the reviewer and a jurisdiction guard was added to the writer brief. One critique dropout and several status downgrades are recorded inside the documents.
- **Not run:** no image was viewed in any coverage case; no CSS or epldata search was executed; no county individual-record crosswalk was run; no Beacon query was made; no application tests exist because no application exists.
- **Rule deviations to disclose:** the screening-geometry researcher sent one request to the USGS 3DEP index layer with `outFields=*` (against the plan's no-bulk rule); it returned zero features and nothing was acquired. Several writer agents ran a read-only `git status`; nothing was staged or committed by them. Two coverage-run restarts re-ran a few agents, which repeated some public queries.

## Blockers
- Production rights for City of Sioux Falls GIS data (CC BY 4.0 wording plus "not intended for use in mapping products for resale") need a written City answer that Carson has not yet authorized anyone to request (G4).
- County sources: Minnehaha REST access is intermittent (firewall), Beacon and Lincoln County GIS sit behind bot walls or agreement gates, and no county source publishes a reuse license (G4, G5).
- Esri World Imagery is token-gated and visualization-only under its published agreement; tracing and AI extraction are outside any documented grant.
- No roof pitch is available from any free source; no rate basis exists until Carson supplies his pricebook (Decision 13).
- The stack (G1), tenancy (G12), authentication (G11), entity model (G13) and the Stage B1 slice (G15) are unmade decisions that block any build.

## Next bounded proposal
The recommended defaults are now recorded as working decisions in `docs/decisions/decision-register.md` (Carson's instruction, 2026-11-02); rows marked pending input still need his values. Carson makes the repository private, supplies the owner-only inputs (pricebook, role names, pilot users, ceilings, the mock), and authorizes one written City GIS rights inquiry. Then one Stage B1 definition task (data-model sketch and acceptance tests, no build) is approved. No implementation is proposed until those land.
