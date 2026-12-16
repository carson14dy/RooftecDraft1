## 2026-12-15: sample 4, the studio import says where to add a structure

Lane sample 4 (the Owner's front-half walk, started by the coordinator for Carson DeYoung). Tier S. Branch `claude/sample4-studio-structure`.

- **Found on the walk:** the first Roof Layer Studio import on a new job (the sample house file, `fixtures/sample-missoula/house/sample-house.rooftec.json`) saved, but "Confirm" and "Confirm all" answered "Choose the structure these lines belong to first." over an empty Structure list: the job had no structure yet and the page gave no way on.
- **Fix:** `app/routes/project-studio-import.tsx` shows a note with a link to the Measure tab when the job has no structure ("This job has no structure yet. Add a structure and its section on the Measure tab, then confirm these lines here.") and when the chosen structure has no section for the roof area; a confirm with no structure at all says "Add a structure on the Measure tab first." A failed structures read now leaves the list unknown and claims nothing (it was read as an empty list). The rule is `app/lib/studio-place.ts`.
- **Test:** `tests/unit/sample4-studio-place.test.ts`.
- **Left open:** the import page's words are English only (no Spanish rows, as before this change); listed in `docs/tasks/sample4-walk.md`.
- No server code, migration, design file or golden value changed.
