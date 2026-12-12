## 2026-12-12: Debug: Tools

Scope: three hand-written fixes in `app/pages/tools/values.ts`; nothing in `app/ui/generated/`, `app/styles/`, the shell links, routes or permission rules changed.

**1. Tab strip arrows stop after one step.** Repro: focus Calendar, press ArrowRight twice; selection stays on Notes. Cause: the key handler called `go` but never moved focus, so the next key press came from the old tab. Fix: after `go`, the handler focuses the new tab (`ownerDocument.getElementById("pg-tab-<tool>")`); wrapping, Home and End as before.

**2. Booking-type switches inert for Project manager and Sales.** Cause: the toggle only checked `can.settings`; the generated switch has no disabled binding, so it looked live. Fix: the row's meta line and the switch's aria-label carry "Only the Owner or an Admin can change this" when `can.settings` is false. A true `disabled` attribute needs the generated panel, which is pinned (open item).

**3. Tasks row wider than 390px.** Cause: the Job select sizes to its longest option, a long job address. Fix: the option shows the address cut at 28 characters with an ellipsis. The CSS route (`app/styles/pages/Tools.css`) is a ported style file and would move the pixel gate, so it was not touched.

**4. Calendar event sheet "No address on file": not fixed.** The client mapping is right (`addr: ev.addressLine`); `eventView` in `server/tools/calendar.ts` never sends an address for calendar or schedule events. Fixing it needs a property join and a decision on who may see the address (GC scope), so it is an API change. Open item.

Tests (red on unfixed code, then green): `tests/unit/tools-values.test.ts`, "debug-tools regressions" (3 tests). No e2e was added; the 390px layout is covered by the label-length test only and was not re-measured in a browser.

Checks: local on Node 22 and PostgreSQL 16; CI is the authority.
