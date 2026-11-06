# CURRENT_STATE

Rooftec, plan revision 19. Updated 2026-11-06 by Claude Code session 1 (P00 + T1). Keep this file short; history lives in git, and the 2026-11-02 version is in commit de018d7.

## Where things stand

- **Active plan:** [docs/plan/rooftec-plan-rev19.md](docs/plan/rooftec-plan-rev19.md) (revision 19, November 5, 2026).
- **Session prompt:** [docs/plan/session-1-prompt.md](docs/plan/session-1-prompt.md). Carson DeYoung approved T1 and the kickoff restructure (§2 rows 1 and 8) on November 6, 2026.
- **Repository:** carson14dy/SiouxFallsApp, **private since 2026-11-06** (B9). At 04:13 UTC the visibility check printed `carson14dy/SiouxFallsApp PRIVATE` and a logged-out request got 404. Earlier checks that morning printed PUBLIC; the session stopped with no commit until Carson changed the setting.
- **Branch:** claude/confident-dijkstra-f8cys5, with draft PR 1 against main. Session 1 added two commits (see [CHANGELOG.md](CHANGELOG.md)) and renamed PR 1 from MERK to Rooftec.
- **Code:** none yet. T2 builds the scaffold.
- **Session 1 output:** CLAUDE.md, docs/spec/ (index, nine specs and the constants page), docs/tasks/T1.md and CHANGELOG.md. The revision 16 copy moved to docs/archive/. Carson approved CLAUDE.md and docs/spec/ on 2026-11-06, together with session 2 (T2 + T3) and the decisions dated in CHANGELOG.md.

## P00 verification (2026-11-06)

| Check | Result |
|---|---|
| Origin | `https://github.com/carson14dy/SiouxFallsApp`: pass |
| Branch | claude/confident-dijkstra-f8cys5. HEAD at start: de018d7, "Decision register: record the plan review's recommended defaults as working decisions" (2026-11-02), 18 commits ahead of main. No uncommitted changes (fresh checkout): pass |
| Draft PR 1 | Open, draft, head on this branch, base main: pass |
| docs/plan/rooftec-plan-rev19.md | Missing at start (pre-step 3 not done). Added at Carson's direction in commit 2a1b3ce, byte for byte from Carson's upload (SHA-256 c93623ee…9742e3). The session prompt was added with only the approval date filled in; the original upload's SHA-256 is 57402017…4499f |
| Visibility (step 2) | PUBLIC before 04:06 UTC, so the session stopped. PRIVATE at 04:13 UTC: pass. Checked with the search-API form of the command (see CLAUDE.md), agreed with Carson because gh in this cloud session may call only search endpoints |
| Design assets (step 3) | docs/design/ holds only README.md, the missing-mock note. Missing and needed before T6 (P02): the approved mock, the ivory/sepia/terracotta palette and both logo variants. They do not block T1 |
| Secrets | None found at start on this branch or on PR 2's branch. Keyword matches are prose, such as "webhook shared secret" |

## Also found

- **PR 2**, an open draft on branch claude/exciting-brown-7gly53: "Add Oracle Cloud Always Free hosting setup", opened by a Claude session at 00:14 UTC on 2026-11-06.
  - **What it adds:** a separate api/ and web/ app, Terraform for an Oracle Cloud server, and a GitHub Actions workflow that deploys over SSH on every push to main.
  - **Why it was outside revision 19 when found:**
    - G1 calls for one process and one app;
    - the project rules allow no accounts and no deploys;
    - §19 hosts the pilot on an existing machine, and Oracle Cloud was never evaluated.
  - **Decision (2026-11-06):** Carson chose to merge it into main with deploys on demand only: the workflow runs when Carson presses "Run workflow". Oracle Cloud becomes the planned pilot host (§2 row 22). T2 replaces its sample app with the single G1 app and adapts its deploy files.
- **README.md** still describes the project as "MERK". Updating it was left out of T1.

## T1 inputs and owners

| Input | Owner | Status |
|---|---|---|
| Plan revision 19 in docs/plan/ | Carson | Done (commit 2a1b3ce) |
| Session 1 approval (§2 rows 1 and 8) | Carson | Approved 2026-11-06 |
| Repository private (§2 row 2, G2) | Carson | Done 2026-11-06 |
| ChatGPT's blueprint PDF | Carson | Not added: Carson's decision, 2026-11-06 (revision 19 governs) |
| Revision 17 (MERK-Claude-Build-Plan-Updated.txt) with appendices A–D | Carson | Not added: Carson's decision, 2026-11-06 (revision 19 governs) |
| ChatGPT's RoofLink review (the source of A1–A24 and of S50's 15 scenarios) | Carson | Not added (2026-11-06) |
| The Rooftec Plan Review document and its reports | Carson | Not added (2026-11-06) |
| Constants page signatures (setup item 4) | Carson; the CPA (money); a roofing reviewer (pitch and sections); counsel (clocks) | Draft, unsigned. Due before migration 001 |
| §2 rows 3–7 | Carson | Row 5 confirmed (America/Chicago). Rows 3, 4 and 6 provisional; row 7 values unset |
| Golden fixture values (setup item 5) | Carson | Confirmed 2026-11-06 (docs/spec/acceptance-pack.md) |
| Approval of CLAUDE.md and docs/spec/ | Carson | Approved 2026-11-06 |
| Design draft #1 (G3, setup item 6) | Claude drafts; Carson changes | Right after session 2; due before T6 |
| Second restore operator (§2 row 21, setup item 7) | Carson names one | Unnamed. Due before the first real customer record |

## Carried forward from 2026-11-02

- **City inquiry.** The one City GIS rights inquiry (G4) has not been sent. It now also carries the four permit questions (docs/spec/permits-lead-source.md) and the four licence questions (§5, W10/F5). A ready-to-send draft with all of those questions is at docs/correspondence/city-gis-rights-inquiry-DRAFT.md (2026-11-06); Carson confirms the entity names and sends it.
- **County and Beacon** sources stay closed to use (G5, Later).
- **Earlier deviation.** The disclosed one-time `outFields=*` request from the November 2 research stays on record; it returned no rows and nothing was acquired.

## Revision 16 wording check

Session 1 compared revision 19's recorded decisions with the archived revision 16 copy and the November 2 decision register ("Reg."). The spot-checked quotes all matched their source. Revision 17 is not in the repository, so any difference may be a deliberate revision 17 change. Revision 16 is not authority. Carson answered four rows on 2026-11-06 and keeps revision 19 as the path, so every row without an answer follows revision 19.

| Item | Revision 19 says | Revision 16 or the register said | To confirm |
|---|---|---|---|
| Dec. 24 review time | "7+ review hours weekly" | A weekly *cap* on Carson's review hours (Reg. 24) | Settled: a minimum (2026-11-06) |
| Dec. 24 spending | "$0 additional spending until finished" | Cost categories 2 and 3 at $0 until a test or provider is approved, plus a monthly model-spend ceiling and a per-task cap (Reg. 24) | Settled: no. AI model usage is outside the $0 rule; Carson covers it (2026-11-06) |
| Dec. 1 and Dec. 15 approval | Only Owner/Admin approves quotes and changes; estimators prepare | "Do not infer quote approval from a role name" (v16 line 36) | Revision 19 stands |
| Dec. 15 order hold | Hold rule S32 is "Needs counsel", with an Owner override | The workflow holds orders and dispatch while the 72-hour window is open (Reg. 15) | Revision 19 stands |
| Dec. 8 screening range | Post-pilot; B1 has none by design | Stage B shows an "honest preliminary range" (v16 line 296) | Revision 19 stands: out of the pilot |
| Dec. 14 selling price | Direct-rate: (base + pitch add-on) × billable squares | "Direct entry of the final customer selling price" (v16 line 212) | Settled: yes (constants PRC-11, 2026-11-06) |
| Dec. 16 reminders | Drafts for Owner/Admin review | "Automatic transactional messages rather than drafts only" (v16 line 378) | Revision 19 stands: drafts |
| G7 task records | "No invented or backfilled measurements" | The November 2 session "is backfilled as task 1" (Reg. G7) | Revision 19 stands: no backfill |
| Dec. 21 design tests | Contrast 4.5:1 text and 3:1 controls | Adds "against worst-case imagery" and "the selected footprint stays visible after selection" (Reg. 21) | Settled: not added back; a new design replaces the old one (2026-11-06) |
| Dec. 3 imagery | No front-of-house imagery goal | "Keep licensed, correctly matched automatic front-of-house imagery as a goal" (v16 line 44) | Revision 19 stands: no goal |
| Dec. 17 readiness signer | Owner/Admin or an authorized PM | Signer open; three roles only | Settled in session 1: an authorized PM is a grant to a named Estimator |
| G8 names | Rooftec, DeYoung Technologies LLC, DeYoung Roofing | MERK (v16 line 14) | Settled: Rooftec (PR 1 renamed in session 1) |

**Probably intentional** (revision 19 matches the November 2 register; confirm only):
- G4: the City inquiry is authorized in principle for Carson to send.
- Dec. 22 and Dec. 23: detailed 3D and solar come after Stage F.
- G18: the restore drill comes before the first real customer record.

**Ambiguous:**
- Dec. 5: the held-out jobs are "5–10 independent completed jobs", where Reg. 5 said Carson's own.
- G1: hosting is "open", where Reg. G1 said it would be chosen in Stage A.
- Dec. 13: the 5 a.m. refresh is called an "app requirement" in §10 but a "goal" in §2 and §21.

## Open questions for Carson

1. Sign §2 rows 3, 4 and 6 on docs/spec/constants.md, and set the row 7 values (overhead, margin, margin floor), before migration 001 (T4).
2. For T10: Oracle's free-tier terms, disk encryption and the field HTTPS address on the Oracle host.
3. Review design draft #1 after session 2.
4. For counsel: the clock rules on docs/spec/constants.md, the holiday table included.
5. Each spec file ends with an Open items list naming the owner and the task that needs it.

## Next

1. **Merge** PR 1, then PR 2, into main, with PR 2's deploy workflow switched to run on demand only (Carson's decision, 2026-11-06).
2. **Session 2 (T2 + T3)**, approved by Carson on 2026-11-06:
   - **T2: scaffold and dev environment.** Done when one command starts the app and database, CI is green on Linux, the hook blocks a planted fake key and a third-party notices file ships (MapLibre BSD). T2 also replaces PR 2's sample app with the single G1 app and adapts its deploy files.
   - **T3: pure domain engine,** with FX03–FX05 as golden tests. The session stops after T3.
3. **Design draft #1**, right after session 2.
4. **Session 3 (T4 + T5)** once Carson approves session 2's work.
