## 2026-12-14: Owner reach, Roof Layer Studio import in the office frame

Brief: [docs/briefs/owner-reach-studio-import.md](../briefs/owner-reach-studio-import.md). Branch `claude/owner-reach-studio-import`.

### Scope
- `app/routes.ts`: `projects/:id/studio-import` moves from the old-screens layout into the office layout (same address).
- `app/routes/project-studio-import.tsx`: no old Cream piece (Shell, PageHead, StatePanel, old styles); kit classes, a `data-sh-words` root, an h1, "Back to the Measure tab". Preview, save and confirm (one line or all), "unknown" never 0 and the refusals are as before; every `data-testid` kept.
- The job Overview's More menu: "Import from Roof Layer Studio…" for the Owner, not on a retired job.
- Words: three rows in English and Spanish.

### Decisions
- Carson, 2026-12-14: build with the recommended option; he may change it later. The studio import is a page of its own inside the office frame, reached from the job's More menu (a51-inventory question 1).

### Checks
- `npm run typecheck`: exit 0. `npm run port:check`: 109 generated files match.
- `npm test` in the builder's worktree: 6090 passed, 2 failed for the environment (`font-host` needs `node_modules`, absent there; `words.test.ts` timed out at 5 s in the full run and passes alone, 32 of 32). CI is the evidence of record.
- `tests/e2e/studio-intake.spec.ts`: not changed, not run locally (no database); CI runs it.
- Pixel gate: the Overview's More button was already drawn for the Owner; only its menu gains an item, and no case opens it.
