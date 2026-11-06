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

_Pending: this comparison (revision 19's recorded decisions against the archived revision 16 wording) was still running at commit time. Its findings arrive in a follow-up commit in session 1. Revision 16 is not authority; differences become open questions._

## Open questions for Carson

1. Approve or change CLAUDE.md and docs/spec/. This approval gates session 2.
2. Sign §2 rows 3–7 on docs/spec/constants.md. For row 5, keep the Menards refresh at 5:00 a.m. America/Denver, or change it to America/Chicago.
3. Add the four missing reference documents to docs/reference/ when convenient.
4. Decide PR 2's future, together with the pilot host (§2 row 22).
5. Supply the design assets before P02.
6. For counsel: the holiday table (docs/spec/constants.md, the note under the clock table).
7. Each spec file ends with an Open items list naming the owner and the task that needs it.

## Next

**Session 2 (T2 + T3)** starts after Carson approves CLAUDE.md and docs/spec/.
- **T2: scaffold and dev environment.** Done when:
  - one command starts the app and database;
  - CI is green on Linux;
  - the hook blocks a planted fake key;
  - a third-party notices file ships (MapLibre BSD).
- **T3: pure domain engine.** FX03–FX05 serve as golden tests. The session stops after T3.

It needs Carson's approval and no outside accounts: GitHub Actions runs within the free minutes on a private repository.
