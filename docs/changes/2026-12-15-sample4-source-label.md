## 2026-12-15: sample 4, the lead source reads the same on every job tab

Lane sample 4 (the Owner's front-half walk, started by the coordinator for Carson DeYoung). Tier S. Branch `claude/sample4-source-label`.

- **Found on the walk:** a lead from "Neighbor of a Rooftec job" read "Source: Neighbor of rooftec job" in the frame's sub line on Measure, Quote, Agreement, Payments, Materials, Production and Closeout, and "Neighbor of a Rooftec job" on the Lead page. A source typed with Other showed "Other" on those tabs.
- **Cause:** `headSourceWord` (`app/pages/project/overview/data.ts`) put the key in title case for a built-in nobody renamed, and ignored the Other name; the Lead page had its own, right rule.
- **Fix:** `headSourceWord` is the one rule (an added source by its label, Other by its typed name, a renamed built-in by its new label, any other built-in by its list label), and the Lead page calls it. The server already sends `lead_source_other`.
- **Test:** `tests/unit/sample4-source-label.test.ts` (all 13 built-ins, renamed, added, Other, none).
- No product rule, server code, migration, design file or golden value changed.
