---
publish: false
type: session
project: Rooftec
date: 2026-12-12
tier: L
status: shipped
---
# 2026-12-12 A32 document screen

**Who:** coordinator (plan gate twice, done gate pending). Roles: Explore x4, builder x2, fixer x2, checker x3, reviewer x2, scribe. Advisor gates: plan (twice), done (pending).
**What:** the customer document viewer (plan A32) is live on `claude/a32-document-screen`: one read path on the list's own checks, the General contractor's rule on the money papers, and the paper as the stored file's own lines. Cost $0.
**When:** 2026-12-12, from main `c0522583`. Not committed or pushed by the scribe; PR pending. CI not yet run.
**Where:** /home/user/a32-doc. Files:
- app/pages/document/ (Document.tsx, bag.ts, data.ts, live.css, words.ts), app/routes/document.tsx, app/routes.ts, app/shell/links.ts, app/pages/project/overview/bag.ts
- public/words/en.json, es.json
- server/documents.ts, server/work-order-lines.ts (new), server/job-documents.ts, server/materials.ts, server/project-overview.ts, server/api.ts
- tests: integration a32-document-screen (new); a15-sweeps, a28-overview; unit a32-document-bag and a32-document-parity (new), shell-links, client-bundle, port-isolation, city-no-real-rows; e2e a32-document.spec.ts (new)
- docs/changes/2026-12-12-A32-screen.md, docs/tasks/A32-screen.md, docs/plan/open-items.md, docs/decisions/decision-register.md, CURRENT_STATE.md
**Decisions to note:**
- The paper is the stored file's own lines, with no drawn blocks: "screen done for every document kind" is not met for the paper region.
- One read path; no role gains closeout, material or permit reads.
- General contractor refused on quote, agreement, change order, invoice, receipt and credit memo (plan row rule; Carson, 2026-11-17).
**Open for Carson:** constant IDs on stored agreements (needs a template change and golden sign-off); certificate and warranty for Sales and the Project manager; send buttons held until P-31; narrower viewer for the Project manager and Sales on some job files.
**Record:** docs/tasks/A32-screen.md; change note docs/changes/2026-12-12-A32-screen.md. Vault unreachable at write time, so this note is parked here.
