## 2026-12-15: sample 4, the front-half walk spec and its running list

Lane sample 4 (the Owner's front-half walk, started by the coordinator for Carson DeYoung). Branch `claude/sample4-walk-spec`.

- `tests/e2e/sample-walk-front.spec.ts`: one serial Playwright walk of the Owner's front half on its own Missoula, MT company (canvass phone, New lead with its source, Lead page, property page, inspection, the sample house's Roof Layer Studio file, quote from the constants, typed-price approval and acceptance, the agreement held for Montana, the deposit held). Synthetic data only; the studio file is sample 1's synthetic house. `tests/e2e/addresses.ts` gives it its client addresses.
- `docs/tasks/sample4-walk.md`: what the walk found, where, and the PR that fixed it or why it is left (the inspection's photos, with sample 5's PR 289; a Montana job's agreement and deposit are held until MTR-1 to MTR-5; no storm-damage finding kind; one consent stamp per contact point; the company zone; South Dakota wording on a Montana quote).
- The spec asserts the fixes of PRs 280 (sample 5), 283, 284, 286 and 291, so it merges after them.
- No product rule, server code, migration or golden value changed.
