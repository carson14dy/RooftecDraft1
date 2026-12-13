# A42 follow-up: the territory link on `/canvass`

- **Task and approval:** started by the coordinator for Carson on 2026-12-13 (maps 2 lane: "A42b, the Canvass board, then A42a-2 if it is not already done"), under Carson's standing approval of 2026-11-06 to work the plan's tasks in order. A42b and A42a-2 were found merged (PRs 148, 154 and 147); the remaining work was the `/map?tab=canvass` blocker in `docs/plan/a51-inventory.md`.
- **Tier:** M (a few files; no schema, auth, money or infra). Run through the mission loop: recon by the coordinator, an advisor call before the first write, checker, reviewer.
- **Goal:** take away the "Rename or reassign a territory" link, which led to an old tab that never renamed or reassigned a territory; correct the records that said it did.
- **Files:** `app/pages/canvass/CanvassPage.tsx`, `app/pages/canvass/values.ts` (comment), `app/routes/canvass.tsx` (comment), `tests/unit/nav-guard.test.ts`, `tests/e2e/a42-canvass.spec.ts`, `public/words/en.json`, `public/words/es.json`, `docs/plan/a51-inventory.md`, `docs/briefs/maps-retire-old-map.md`, `CURRENT_STATE.md`, `docs/changes/2026-12-13-a42-territory-link.md`, this record.
- **Effort:** not measured.
- **Checks and defects:** see the pull request's CI run and the change note. Local results are in the "Checks" section below.
- **Exit lines:** none touched.
- **Wall clock:** not measured.
- **Provider wait and user wait:** not measured; no user wait (no question was asked).
- **Cost:** $0 (no paid service).

## Checks
Local run, 2026-12-13, checker:
- `npm run typecheck`: exit 0.
- `npx vitest run` on `nav-guard`, `canvass-values`, `canvass-parity`, `words-screens`, `debug-office-words`: 139 passed.
- `npm run words:check`: 7545 keys in English and in Español, every key has its twin.
- `npm test`: 319 files passed, 1 skipped; 6020 tests passed, 1 expected fail, 5 skipped, 1 todo.
- `npm run secrets:check`: 2657 files, no credentials found.
- Reviewer: no findings. It confirmed in `CanvassPanel.tsx`, `CanvassSection.tsx`, `BuildingPanel.tsx` and `map.tsx` that the old tab never renamed or reassigned a territory.
- `tests/e2e/a42-canvass.spec.ts` (the flipped assertion) runs in CI only (it needs the database); see pull request 218.
- Defects: none found.

## Open items
- The territory rename and reassign control: Carson's design (see the change note).
- A42's "retires `CanvassPanel.tsx`, `CanvassSection.tsx`" stays unmet: `map.tsx` still mounts them, and `Field-Sales` (A40, parked) and the `mx2`, `mx4`, `t6` specs still reach `/map`. That goes with A51.
