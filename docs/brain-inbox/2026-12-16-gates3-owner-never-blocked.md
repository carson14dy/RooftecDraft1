---
publish: false
type: session
project: Rooftec
date: 2026-12-16
tier: L
status: in review
---
# 2026-12-16 Gates 3: nothing the Owner does is blocked

- **Mission.** Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge" and "I want that for the entire rooftec app as well. Nothing for the owner should be blocked"; "Keep the exceptions".
  - This lane covered everything but legal (legal 1) and documents and money (gates 2).
  - Tier L. Advisor gates: plan and done. Agents: Explore scouts for the inventory and recon, builders by area, a fixer per failure or finding, a reviewer per pull request.
- **Inventory.** 115 Owner stops with file and line (pull request 302): 480 server refusals and 326 database raises, checked mechanically against four sweeps by area.
- **Pull requests.**
  - Merged: 308 (leads, pipeline, customers, inquiries, visits) and 313 (lead sources, areas, canvass, watched addresses, view-as).
  - Ready: 311 (measuring, studio import, hidden conditions, materials), 315 (work days, production, readiness, closeout) and 317 (deleting jobs).
  - Held as drafts: 320 (the record) and 321 (the Owner's totals and the pitch reason).
- **Pattern.**
  - Legal 1's block: `requireAcknowledged` answers 409 `acknowledge_required` until the request names the fingerprint, then writes `warning_ack`.
  - This lane added `warning_acknowledged()` (migration 360) for database triggers that repeat a rule. A blank reason after Acknowledge is stored as "No reason given (warning acknowledged)."
- **Lessons.**
  - A warning whose subject is the job and whose facts don't name the action becomes a standing waiver; put the request's own identity in its facts.
  - Lien-clock inputs (work day before execution, completion day, delivery date) were left as refusals, for an owner to decide.
  - `.gitignore`'s `node_modules/` doesn't ignore a symlink. A merge committed one, and a checkout then wiped the dependencies (fixed in 311 and 317).
  - Worktrees sharing one PostgreSQL cluster break each other's login-role tests; use one fresh database per run.
- **Open for Carson.** See open-items, "Gates 3":
  - delete for good;
  - who converts the lien-clock inputs and the closeout documents;
  - the Maps permit tag and changing your phone;
  - any member's Acknowledge when other roles return.
