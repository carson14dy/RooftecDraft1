---
publish: false
type: session
project: Rooftec
date: 2026-12-14
tier: L
status: shipped
---
# 2026-12-14 Owner-only mode, Owner recovery and two-factor sign-in

- **Mission and gates.** Owner lane 1, tier L (auth). Agents: Explore, builder (x2), checker, reviewer (x2), advisor plan and done gates. No strike gate.
- **Pull requests.** 237 (owner-only mode plus `reset-password`, migration 130) is merged. 249 (opt-in TOTP two-factor plus `two-factor-off`, migration 131) is stacked on it.
- **Decisions.** Each is "Carson, 2026-12-14: build with the recommended option; he may change it later".
  - `ROOFTEC_OWNER_ONLY` is on unless `off`, so it fails closed.
  - Only the Owner signs in. Others see "Access ended", and their old sessions end at their next request.
  - Adding people and companies is refused.
  - Recovery is a server CLI token valid 24 hours, which signs out every device.
  - Two-factor is opt-in, not required, because with one user a lost phone would lock him out.
- **Lessons.**
  - A new function granted to `rooftec_auth` must also go into `AUTH_GRANTS` (`server/db-logins.ts`), or the server refuses to start.
  - Better Auth's TOTP key is the base32 setup key decoded to the raw string. Passing the base32 text to `createOTP` gives wrong codes.
  - Trusted-device rows (`trust-device-*` in `auth_verification`) survive the plugin's own disable; `two-factor-off` deletes them.
  - `open-items.md` conflicts with every lane that appends at its end. Placing a section mid-file avoids the conflict.
- **Open for Carson.**
  - Required or optional two-factor, and the sensitive actions (permissions.md open item 2).
  - The new pages are English only.
  - View as previews only members who already exist.
- **Records.**
  - Notes: docs/changes/2026-12-14-owner-only.md and docs/changes/2026-12-14-owner-two-factor.md.
  - Tasks: docs/tasks/owner-only.md and docs/tasks/owner-two-factor.md.
- **Parking.** The brain was not reachable (`../dyt-brain` is absent), so this note is parked here.
