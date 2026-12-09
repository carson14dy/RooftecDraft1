---
name: mission
description: Runs a build task through the crew loop (tier, recon, plan, build, check, review, fix, accept, record). Use for any tier M or L change, or when handed a brief.
argument-hint: "[brief path or task]"
---

# Mission

Input: $ARGUMENTS. A path is a brief to read; anything else is the task itself.

Run the passes in order. Wait for each worker's report before starting the next pass. Tier S runs passes 1, 2, 5 (your own edit), 6 and 9.

## 1. Intake
Restate the mission as: goal (one line), acceptance checks, out of scope.
Done when every acceptance check is a command to run or a result a person can observe. If one cannot be made concrete from the brief and the repo, ask the user that one question.

## 2. Tier
Assign S, M or L using the tiers in CLAUDE.md. State the tier and the reason in one line.

## 3. Recon (M, L)
Send Explore the specific questions the plan depends on.
Done when every file the plan will touch is named with a `path:line` anchor.

## 4. Plan (M, L)
Write tickets. Each ticket: goal, owned files, check command, depends-on.
Done when every acceptance check maps to at least one ticket and tickets that run in parallel own disjoint files.
- Tier L: pass the plan gate, then show the user the plan and wait for a go.
- Tier M: show the plan in 10 lines or fewer and keep going.

## 5. Build
One builder per ticket. Start tickets together only when their owned files are disjoint and neither depends on the other.

## 6. Check
Send checker every check command from the tickets plus the project commands in CLAUDE.md.

## 7. Review (M, L)
Send reviewer the brief (or the restated mission) and the base ref to diff against.

## 8. Fix
Failing checks and reviewer findings marked BLOCKER or SHOULD-FIX go to fixer with their evidence, then back to checker. Reviewer re-checks only the findings that were fixed.
Count strikes per check. Second strike on the same check: pass the strike gate, then give fixer one more round. Third strike: stop and hand the user the evidence and what was tried.

## 9. Accept
List every acceptance check with PASS or FAIL and its evidence line.
Done when every check is PASS, or the user has the exact list of what fails and why.
Tier L: pass the done gate before reporting.

## 10. Record (M, L)
Send scribe a summary: mission, tier, agents used, gates used, files changed, decisions with reasons and who made each, checks with results, open items. If `graphify-out/` exists, have checker run `graphify update .`.
Then report to the user in 12 lines or fewer: what changed, evidence, open items.
