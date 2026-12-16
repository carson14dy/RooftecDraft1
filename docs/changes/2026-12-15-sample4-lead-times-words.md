## 2026-12-15: sample4-lead-times-words, the Lead page names the zone its times are in

Lane "sample 4" walked the Owner's Missoula job (2026-12-15). Tier M. Branch `claude/sample4-lead-times-words`.

- **The hole.** The Speed to lead sentence "Times are Central. Business minutes count Mon to Fri 8:00 to 5:30 and Sat 9:00 to 5:00." was drawn as the design typed it. Live it was false on a Missoula job: the inquiry and first-contact times are drawn in the job's zone (Mountain), while the server counts business minutes in the company's zone with the company's own `business_hours` week.
- **Re-pin** of `design/canvas/v1/Project-Lead.dc.html` (the pattern of `2026-12-13-screen-done-agreement.md`): the sentence is the hole `pgSpNote`; the design's logic (and `app/sample/lead-design.ts`) returns the old sentence, so the sample render is unchanged and no reference picture is re-made. `SHA256SUMS` and `tests/visual/goldens/manifest.json` carry the new design hash (the two `page-lead-*` entries); the generated files and `docs/tasks/A1b-port-report.md` follow from `npm run port`.
- **Live text** (`speedNote` in `app/pages/project/lead/repin-keys.ts`): "Times are {zone}." for the job's zone (Central, Mountain, Eastern, Pacific; any other zone as "Times are in the job's time zone, {name}."), then "Business minutes count the company's business hours, in the company's time zone." The page carries neither the company's week nor its zone, so it names neither.
- **Words.** Two new rows in English and Spanish; the four zone sentences reuse existing rows.
- **Tests.** Unit `sample4-lead-times-words` (Missoula, Sioux Falls, other zones; the design and sample keep the old text); `repin-text-nodes` and `a29-lead-parity` list the new hole.
- No product rule, workflow, golden fixture value, server code or migration changed. Pixel gate runs in CI.
