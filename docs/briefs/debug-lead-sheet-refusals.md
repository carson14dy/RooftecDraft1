# Brief: Debug: Lead sheets show the server's refusals

Project: Rooftec
Tier guess: S (one page controller, one pure helper, no schema, auth or money)
Skill stack (DYT Brain, Skill stacks): Bug fix

## Goal
When a save on the Lead page's visit, consent, Lead from or sales language sheet is refused (401, 403, a 409 that is not a stale revision, 400), the person sees the server's sentence, the sheet stays open and the typing is kept.

## Why
The refusal was computed (`app/pages/project/lead/sheets.ts`, `saveSheet`) and put in `Sheet.msg`, but the generated sheets have no message line, so the press looked like it did nothing.

## Scope
- In: `app/pages/project/lead/sheets.ts`, `Lead.tsx`, `app/routes/project-lead.tsx`, tests, records.
- Out: `app/ui/generated/` (a design re-pin; `npm run port:check` stays green); new wording.

## Context pointers
- `app/pages/project/lead/sheets.ts` (`saveSheet`), `app/kit/Toast.tsx`, `app/shell/office-context.ts` (the popup manager `m`), `app/ui/StatusLine.tsx`.
- Pattern: `app/shell/popups/people.ts` (`m.toast.show(r.message)`).

## Constraints
- No generated file edited; no new wording; no new dependency.

## Acceptance checks
- [ ] `npx vitest run tests/unit/a29-lead-writes.test.ts` passes (red before the fix)
- [ ] `npm run typecheck`, `npm test`, `npm run port:check`, `npm run secrets:check` exit 0
- [ ] a29-lead e2e: a mocked 401 and 409 on the language sheet and a 403 on Lead from show the sentence in the toast, with the sheet open and the note kept
