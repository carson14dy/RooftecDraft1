---
publish: false
type: session
project: Rooftec
date: 2026-12-12
tier: L
status: shipped
---
# 2026-12-12 A43 Pricebook screen

**Who:** coordinator (plan gate held once on six points, settled; done gate held once and settled). Roles: Explore x3, builder x3, fixer x1, checker x1, reviewer x2, scribe.
**What:** the Pricebook page (plan A43, screen split off as A43b) is built on `claude/a43-pricebook-screen`. Flags come from the write routes' own checks, per line and per person. The old Cream page is retired. Cost $0.
**When:** 2026-12-12, from main `c26640e9` (main merged again, `a570319b`). PR #170. CI green on `c1efaefc`; the pixel gate renders the sample build, so screen done is not measured.
**Where:** /home/user/a43-pb. Files:
- app/pages/pricebook/ (Pricebook.tsx, bag.ts, data.ts, import.ts, repin-keys.ts, tabs.ts, words.ts, writes.ts), app/routes/pricebook.tsx, app/routes.ts, app/shell/links.ts
- server/pricebook.ts, server/settings.ts
- design/canvas/v1/Pricebook.dc.html (re-pin), public/words/en.json and es.json
- docs/changes/2026-12-12-A43-screen.md, docs/tasks/A43-screen.md, docs/plan/open-items.md, docs/decisions/decision-register.md, CURRENT_STATE.md
**Decisions to note:**
- Suppliers tab held, and the General contractor's add-product and full Suppliers rights withheld: engine work needed (open item 1 in the A43 screen section).
- Restore on a supplier price clears it to unknown until Carson names a default.
- Import entry only with the import permission; LAB-5 refused by the import.
- Standing price (Emergency tarp) is Owner/Admin only, read only when permitted.
**Open for Carson:** Sales proposal flow for PRC-1 and PRC-2 (parked); suppliers read route; hidden-conditions read; the GET /pricebook/costs check.
**Next:** the coordinator merges PR #170. The A43 plan row stays open (screen done not measured, Suppliers and hidden conditions held).
