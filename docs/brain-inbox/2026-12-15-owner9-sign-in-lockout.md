---
publish: false
type: session
project: Rooftec
date: 2026-12-15
tier: L
status: shipped
---
# 2026-12-15 Owner 9: sign-in lockout

- **Mission and gates.**
  - Owner lane 9, tier L (auth plus migration 270).
  - Agents: two builders (server, then client, page and e2e), reviewer twice, fixer once and checker. The coordinator made the last small fixes.
  - Advisor gates: plan and done. No strike gate.
- **Pull request.** 268, green on CI before being marked ready.
- **Decisions.** Each is "Carson, 2026-12-14: build with the recommended option; he may change it later".
  - Thresholds: 5 wrong passwords per email or 10 per address, then a 1-minute pause that doubles up to 15 minutes. The counts are forgotten after 24 hours. These are LCK-1 to LCK-5 in constants.md.
  - Unknown emails are paused exactly like real ones.
  - The audit records each lock start and each clear only.
  - The Owner clears locks from a page below Settings, with `clear-sign-in-locks`, or with a set-password token.
- **Lessons.**
  - Count a sign-in try before the password check, not after. Otherwise a parallel burst gets a check per request before the lock starts.
  - Better Auth's after hooks are skipped when the handler throws a non-`APIError`, so a reservation can leak a count. That is harmless here: the 24-hour forget time or the next success clears it.
  - A definer function writing an actor-less `audit_event` row needs the `audit_event_actor()` trigger to allow it. Keep that exemption narrowed to one table name.
  - Wrap every lock-store call made after an answer is decided in try/catch. A right password must never become a 500.
- **Open for Carson.** Someone who knows his email can keep his account paused 15 minutes at a time. The values are his to change.
