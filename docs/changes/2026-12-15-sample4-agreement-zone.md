## 2026-12-15: sample 4, the Agreement tab names the job's time zone

Lane sample 4 (the Owner's front-half walk, started by the coordinator for Carson DeYoung). Tier S (display only). Branch `claude/sample4-agreement-zone`.

- **Found on the walk:** a Missoula job (America/Denver) with no agreement yet read "Times are local time (America/Chicago)" twice on its Agreement tab (the status pill and the rules-pack line), the company's zone.
- **Cause:** the page fell back from the agreement's zone straight to the company's (`app/pages/project/agreement/bag.ts`, `executed.ts`), skipping the job's own zone that the route already gives the page (A60c, `useJobZone`).
- **Fix:** the agreement's zone, else the job's, else the company's, for the zone line, the rules-pack line and the sending log's times. Display only: no clock, deadline, save parsing (`save.ts`) or server rule changed; an executed agreement's own zone still wins; Sioux Falls jobs read as before.
- **Test:** `tests/unit/a33c-agreement-bag.test.ts` (a Missoula job before an agreement; a prepared agreement's zone still wins).
- The hold itself is unchanged: a Montana job's agreement stays held (`rule_set_unknown`) until MTR-1 to MTR-5 are set.
