# CURRENT_STATE

Rooftec, plan revision 19. Updated 2026-11-06 by Claude Code session 1 (P00 + T1). Keep this file short; history lives in git, and the 2026-11-02 version is in commit de018d7.

## Where things stand

- **Active plan:** [docs/plan/rooftec-plan-rev19.md](docs/plan/rooftec-plan-rev19.md) (revision 19, November 5, 2026).
- **Session prompt:** [docs/plan/session-1-prompt.md](docs/plan/session-1-prompt.md). Carson DeYoung approved T1 and the kickoff restructure (§2 rows 1 and 8) on November 6, 2026.
- **Repository:** carson14dy/SiouxFallsApp, **private since 2026-11-06** (B9). At 04:13 UTC the visibility check printed `carson14dy/SiouxFallsApp PRIVATE` and a logged-out request got 404. Earlier checks that morning printed PUBLIC; the session stopped with no commit until Carson changed the setting.
- **Branch:** claude/confident-dijkstra-f8cys5, with draft PR 1 against main. Session 1 added two commits (see [CHANGELOG.md](CHANGELOG.md)) and renamed PR 1 from MERK to Rooftec.
- **Code:** none yet. T2 builds the scaffold.
- **Session 1 output:** CLAUDE.md, docs/spec/ (index, nine specs and the constants page), docs/tasks/T1.md and CHANGELOG.md. The revision 16 copy moved to docs/archive/. Every draft awaits Carson's approval, which gates session 2.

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
  - **Why it is outside revision 19:**
    - G1 calls for one process and one app;
    - the project rules allow no accounts and no deploys;
    - §19 hosts the pilot on an existing machine, and Oracle Cloud was never evaluated.
  - **Status:** Carson chose to keep it, and it stays open and untouched. Nothing has deployed, because the workflow exists only on that branch. Merging PR 2 into main would turn the deploy on. Its future belongs with §2 row 22, the pilot host.
- **README.md** still describes the project as "MERK". Updating it was left out of T1.

## T1 inputs and owners

| Input | Owner | Status |
|---|---|---|
| Plan revision 19 in docs/plan/ | Carson | Done (commit 2a1b3ce) |
| Session 1 approval (§2 rows 1 and 8) | Carson | Approved 2026-11-06 |
| Repository private (§2 row 2, G2) | Carson | Done 2026-11-06 |
| ChatGPT's blueprint PDF | Carson | Missing from docs/reference/ |
| Revision 17 (MERK-Claude-Build-Plan-Updated.txt) with appendices A–D | Carson | Missing. Recorded decisions in docs/spec/ use revision 19's wording until checked against it |
| ChatGPT's RoofLink review (the source of A1–A24 and of S50's 15 scenarios) | Carson | Missing |
| The Rooftec Plan Review document and its reports | Carson | Missing. docs/plan-review.md is the November 2 review of revision 16, not this document |
| Constants page signatures (setup item 4) | Carson; the CPA (money); a roofing reviewer (pitch and sections); counsel (clocks) | Draft, unsigned. Due before migration 001 |
| §2 rows 3–7 | Carson | Provisional or unset in docs/spec/constants.md |
| Golden fixture values (setup item 5) | Carson | Confirmed 2026-11-06 (docs/spec/acceptance-pack.md) |
| Approval of CLAUDE.md and docs/spec/ | Carson | Pending; gates session 2 |
| Design assets (G3, setup item 6) | Carson | Missing. Due before T6 |
| Second restore operator (§2 row 21, setup item 7) | Carson names one | Unnamed. Due before the first real customer record |

## Carried forward from 2026-11-02

- **City inquiry.** The one City GIS rights inquiry (G4) has not been sent. It now also carries the four permit questions (docs/spec/permits-lead-source.md) and the four licence questions (§5, W10/F5).
- **County and Beacon** sources stay closed to use (G5, Later).
- **Earlier deviation.** The disclosed one-time `outFields=*` request from the November 2 research stays on record; it returned no rows and nothing was acquired.

## Revision 16 wording check

Session 1 compared revision 19's recorded decisions with the archived revision 16 copy and the November 2 decision register ("Reg."). The spot-checked quotes all matched their source. Revision 17 is not in the repository, so any difference may be a deliberate revision 17 change. Revision 16 is not authority; each row is a question for Carson, and the specs follow revision 19 until Carson answers.

| Item | Revision 19 says | Revision 16 or the register said | To confirm |
|---|---|---|---|
| Dec. 24 review time | "7+ review hours weekly" | A weekly *cap* on Carson's review hours (Reg. 24) | A minimum or a cap? |
| Dec. 24 spending | "$0 additional spending until finished" | Cost categories 2 and 3 at $0 until a test or provider is approved, plus a monthly model-spend ceiling and a per-task cap (Reg. 24) | Do the model-spend ceiling and per-task cap still apply? |
| Dec. 1 and Dec. 15 approval | Only Owner/Admin approves quotes and changes; estimators prepare | "Do not infer quote approval from a role name" (v16 line 36) | Is approval tied to the Owner/Admin role, or to an explicit permission? |
| Dec. 15 order hold | Hold rule S32 is "Needs counsel", with an Owner override | The workflow holds orders and dispatch while the 72-hour window is open (Reg. 15) | Was the hold already recorded, and does the Owner override stand? |
| Dec. 8 screening range | Post-pilot; B1 has none by design | Stage B shows an "honest preliminary range" (v16 line 296) | Confirm the range is out of the pilot |
| Dec. 14 selling price | Direct-rate: (base + pitch add-on) × billable squares | "Direct entry of the final customer selling price" (v16 line 212) | Is a typed final price still allowed? |
| Dec. 16 reminders | Drafts for Owner/Admin review | "Automatic transactional messages rather than drafts only" (v16 line 378) | Drafts only in the pilot, automation later? |
| G7 task records | "No invented or backfilled measurements" | The November 2 session "is backfilled as task 1" (Reg. G7) | Drop the backfill, or file that record without invented numbers? |
| Dec. 21 design tests | Contrast 4.5:1 text and 3:1 controls | Adds "against worst-case imagery" and "the selected footprint stays visible after selection" (Reg. 21) | Add both back to the design tests? |
| Dec. 3 imagery | No front-of-house imagery goal | "Keep licensed, correctly matched automatic front-of-house imagery as a goal" (v16 line 44) | Keep the goal? |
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

1. Approve or change CLAUDE.md and docs/spec/. This approval gates session 2.
2. Sign §2 rows 3–7 on docs/spec/constants.md. For row 5, keep the Menards refresh at 5:00 a.m. America/Denver, or change it to America/Chicago.
3. Add the four missing reference documents to docs/reference/ when convenient.
4. Decide PR 2's future, together with the pilot host (§2 row 22).
5. Supply the design assets before P02.
6. For counsel: the holiday table (docs/spec/constants.md, the note under the clock table).
7. Answer the questions in the revision 16 wording check above.
8. Each spec file ends with an Open items list naming the owner and the task that needs it.

## Next

**Session 2 (T2 + T3)** starts after Carson approves CLAUDE.md and docs/spec/.
- **T2: scaffold and dev environment.** Done when:
  - one command starts the app and database;
  - CI is green on Linux;
  - the hook blocks a planted fake key;
  - a third-party notices file ships (MapLibre BSD).
- **T3: pure domain engine.** FX03–FX05 serve as golden tests. The session stops after T3.

It needs Carson's approval and no outside accounts: GitHub Actions runs within the free minutes on a private repository.
