## 2026-12-15: Sample 5, the breadcrumb keeps the space between the job number and the address

Branch `claude/sample5-crumb-space`. Found by the sample 5 walk of the back half ([record](../tasks/sample5-walk.md), issue 1).

### Scope
- `app/shell/ProjectFrame.tsx`: the breadcrumb's job link read "P-10013280 Walk Ave" on every project tab. The link is `display:inline-flex` (`app/styles/kit.css`, `.kit-crumb a`), and the job number's text and the typed address's span were two flex items, so the space between them was dropped. The number, the space and the address now sit in one span, one inline run, as the design's single "P-1001 3280 Walk Ave" text does. A job with no address was one text already and is unchanged.
- `tests/unit/sample5-crumb-space.test.ts`: new; renders the crumb and checks the one run.

### Decisions
- None needed: a display fault, no rule or value changes.

### Checks
- `npx vitest run` on the new test and the ten frame and page bag tests: 280 passed. `npm run typecheck`: passed.
