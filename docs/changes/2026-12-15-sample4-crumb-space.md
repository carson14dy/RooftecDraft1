## 2026-12-15: sample 4, the job breadcrumb's missing space

Lane sample 4 (the Owner's front-half walk, started by the coordinator for Carson DeYoung). Tier S. Branch `claude/sample4-crumb-space`.

- **Found on the walk:** every job tab's breadcrumb read "P-10011234 Sample Ct" (Lead, Measure, Quote, Agreement and the rest).
- **Cause:** the crumb's job link is `display:inline-flex` (`app/styles/kit.css`, port output). `app/shell/ProjectFrame.tsx` gave it two children, the text "P-1001 " and the address span, so each became a flex item and the text item's trailing space was dropped.
- **Fix:** the job number and the address sit in one span, the link's only flex item, so the space is drawn. The design, `kit.css`, the generated frame and the sample build are unchanged (the sample build's crumb is one string), so no reference picture moves.
- **Test:** `tests/unit/sample4-crumb-space.test.ts` (fails on the old two-child markup).
- No product rule, workflow, server code, migration or golden value changed.
