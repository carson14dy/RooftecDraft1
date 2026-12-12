# Brief: Debug: the 404 page and "Sign in first." in Español

Project: Rooftec
Tier guess: M (two small word fixes in old-screen and office route files, plus two word rows)
Skill stack: Bug fix

## Goal
A signed-in member whose language is Español reads the 404 page and the server's "Sign in first." in Español.

## Why
A Spanish member opened an unknown address and read "404 Not Found"; a Spanish General contractor saw "Sign in first." raw on Tools, Tasks after the session ended.

## Scope
- In: the old-screens ErrorBoundary mounts the words walk and marks its heading a words root; the Tools route's own boundary (an unknown tool such as `/tools/zzz`) draws the same line inside the office frame; the word rows `app.sign-in-first`; a unit test and an e2e for each.
- Out: the old ErrorBoundary's stack trace for a non-response error; other English-only strings seen in the walk (listed in the change note); the public pages' language (signed-out visitors stay English).

## Context pointers
- `app/routes/_old-screens.tsx`, `app/shell/old-words.tsx`, `app/shell/words.ts` (`walkWords`), `public/words/*.json`, `app/lib/api.ts:29`, `app/shell/lead-sheets/new-lead.ts:171`

## Acceptance checks
- [ ] `npx vitest run tests/unit/debug-error-words.test.ts`; `npm run words:check`; `npx playwright test tests/e2e/debug-error-words.spec.ts`; `npm run typecheck`; `npm test`; `npm run secrets:check`.
