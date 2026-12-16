# Task record: Sample 1, the synthetic Missoula cul-de-sac

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Twelve generated homes on a synthetic cul-de-sac laid out like Carson's description, each with a Roof Layer Studio file measured from its own model, a manifest, and aerial, oblique, street and front renders |
| Approved | Carson DeYoung, 2026-12-15, relayed by the coordinator session ("create an entire culdesac of different generated homes of about 12 …") |
| Files | `scripts/sample-house/culdesac.py`; `scripts/sample-house/build_house.py` (library changes only); `fixtures/sample-missoula/culdesac/`; `tests/unit/culdesac.test.ts`; `tests/unit/roof-geometry.ts`; the change note; CURRENT_STATE.md |
| Tier and effort | M (no migration, no product rule, no golden value). Effort: not measured |
| Model | Not written here: this environment keeps model identifiers out of repository files |
| Branch | `claude/sample1-culdesac`, from `claude/sample1-house` (pull request 275) |

## Checks and defects

| Check | Result |
|---|---|
| `build_house.py` after the library changes | Its `sample-house.rooftec.json` and `roof-planes.json` are byte-identical to the fixture |
| Lot 7 against the sample house | The measured block and the gauges are identical (test) |
| Spot check against the closed form | Lot 1 (48 × 28 ft gable at 5/12): plan 51 × 31 = 1,581 sq ft × 1.0833 = 1,712.8 sq ft, measured 1,712.75. Rakes 4 × √(15.5² + 6.46²) = 67.17 ft, measured 67.17 |
| Preview renders, reviewed on contact sheets | Defects found and fixed: front-yard trees in front of the houses; a front camera 20 m out stood across the street, 4 m from a parked car; two bulb driveways overlapped in one plane and rendered black; the street and the bulb shared a plane (black square); the aerial cropped the bulb lots; the oblique view missed the horizon |
| Full render (48 samples, 4 CPU cores) | 15 views. Per view: aerial 66 s (second take), oblique 59 s, street 36 s, each front 22 to 31 s. Total 1.4 MB |
| `npx vitest run tests/unit/culdesac.test.ts tests/unit/sample-house.test.ts` | 10 of 10 pass |
| `npm run typecheck`, `secrets:check`, `licenses:check` | see the pull request |

Exit lines (rev 17): none touched.

## Wall clock, waits and cost

- **Wall clock:** not measured.
- **Provider wait and user wait:** not measured.
- **Cost:** $0. CPU only; no GPU was rented and nothing was bought.

## Open questions for Carson

1. **The renders are stylized.** Trees are low-poly and the lighting is soft overcast. If the canvass screens need photoreal fronts, a GPU render with more detail is the next step, and that is a cost decision.
2. **The replacement phases.** They are already built for the sample house in pull request 279. The coordinator has since moved that work to the sample 3 lane, so whether 279 merges or sample 3 rebuilds it is the coordinator's call.
