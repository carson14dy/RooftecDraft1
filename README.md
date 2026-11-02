# MERK — Sioux Falls roofing app (planning phase)

MERK is the company name (Montana Exterior Risk Knowledge; the company is based in Montana).
This repository holds the planning, research and eventual implementation of MERK's contractor-only
roofing, weather, lead-management, property-project and solar software. The first deployment is a
pilot with Carson's own roofing operation in **Sioux Falls, South Dakota**.

**Status: planning and research complete for this pass (2026-11-02). No application code exists yet. Nothing here
authorizes a build, a provider contract, an account, or any customer-facing action. Start with `docs/plan-review.md`.**

## Where things are

| Path | What it is |
|---|---|
| `docs/reference/MERK-Claude-Build-Plan-v16.txt` | The authoritative plan (v16, Nov 1-2 2026) exactly as shared in Slack `#sioux-falls-app`. Read-only reference; later explicit instructions from Carson take precedence. |
| `CURRENT_STATE.md` | Short, always-current status: what task is approved, what changed, what passed/failed/not run, blockers, next proposal. |
| `docs/decisions/decision-register.md` | The 24 planning decisions plus gaps the plan does not list, each with status, what is still open, and whether Carson can close it today. |
| `docs/plan-review.md` | Review of plan v16: what to improve and which decisions can be finished before the build. |
| `docs/research/` | Source and provider research with evidence ledgers (URLs, UTC retrieval times, evidence class). |
| `docs/research/source-rights-ledger.md` | Source-by-use rights record required by plan Section 5. |
| `docs/sioux-falls-coverage-note.md` | Plan Section 3 output: the bounded up-to-five-property public-source coverage investigation. |

## Working rules carried from the plan

- One bounded, explicitly approved task at a time. Research recommendations are not decisions.
- Public, read-only, non-metered sources only until a provider use is separately authorized.
- No owner/contact collection, no bulk acquisition, no bypassing a denial or a terms gate.
- Unknown stays unknown: no invented prices, pitches, dimensions, rates or coverage claims.
- Keep property, structure, roof section, job and permit distinct in every design.
