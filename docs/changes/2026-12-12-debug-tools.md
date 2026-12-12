## 2026-12-12: Debug: Tools

Scope: three hand-written fixes in `app/pages/tools/values.ts`; nothing in `app/ui/generated/`, `app/styles/`, the shell links, routes or permission rules changed.

**1. Tab strip arrows stop after one step.** Repro: focus Calendar, press ArrowRight twice; selection stays on Notes. Cause: the key handler called `go` but never moved focus, so the next key press came from the old tab. Fix: after `go`, the handler focuses the new tab (`ownerDocument.getElementById("pg-tab-<tool>")`); wrapping, Home and End as before.

**2. Booking-type switches inert for Project manager and Sales.** Cause: the toggle only checked `can.settings`; the generated switch has no disabled binding, so it looked live. Fix: the row's meta line and the switch's aria-label carry "Only the Owner or an Admin can change this" when `can.settings` is false (the row shows the short form "Owner or Admin sets this", since the full sentence was cut off on desktop; the aria-label keeps the full sentence). A true `disabled` attribute needs the generated panel, which is pinned (open item).

**3. Tasks row wider than 390px.** Cause: the Job select sizes to its longest option, a long job address. Fix: the option shows the address cut at 28 characters with an ellipsis. The CSS route (`app/styles/pages/Tools.css`) is a ported style file and would move the pixel gate, so it was not touched.

**4. Calendar event sheet "No address on file": not fixed.** The client mapping is right (`addr: ev.addressLine`); `eventView` in `server/tools/calendar.ts` never sends an address for calendar or schedule events. Fixing it needs a property join and a decision on who may see the address (GC scope), so it is an API change. Open item.

Tests (red on unfixed code, then green): `tests/unit/tools-values.test.ts`, "debug-tools regressions" (3 tests). No e2e was added; a browser walk of the branch build then confirmed: arrows move selection and focus through the tabs; Project manager and Sales see the reason on both switches; at 390px with a 61-character job address the Add button spans x 324–374 and adds the task. The e2e specs a21, a22 and a23 pass (4 of 4) on a fresh database.

Open items: the reason text has no Spanish row yet (the field Spanish batch is separate); PM and Sales still see the switches green, since the generated switch has no disabled style.

Checks: local on Node 22 and PostgreSQL 16; CI is the authority.
