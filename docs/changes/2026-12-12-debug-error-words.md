# Debug: the 404 page and "Sign in first." in Español (2026-12-12)

Branch `claude/debug-error-words`, from main at `67aa2e2e`.

## Repro
1. A member whose language is Español opens `/nope` or `/tools/zzz`: the page said "404 Not Found". `/nope` ends in the old-screens ErrorBoundary, which replaces the layout and so the `<OldScreenWords />` walk, and its h1 was not a words root. `/tools/zzz` throws a 404 from the Tools loader, inside the office layout, which has no boundary; it fell to React Router's default page.
2. A session ends, then a save answers 401 "Sign in first."; the forms show the server's message as it came. "Your role does not allow this." read in Español because it has a row (`app.your-role-does-not-allow-this`); "Sign in first." had none.

## Fix
- `app/shell/route-error.tsx` (new): `StatusLine` draws the status and the words as separate text nodes inside an h1 marked `data-sh-words`; for a 404 the words are "Not found", which matches `app.not-found`. Another status keeps the server's text. `RouteError` is the boundary for a page inside the office frame.
- `app/routes/_old-screens.tsx`: the ErrorBoundary mounts `<OldScreenWords />` and draws `StatusLine`. A signed-out visitor has no language (`/api/me` answers an error, `readWho` returns null), so the walk draws nothing and the page stays English (checked by the e2e).
- `app/routes/tools.tsx`: `ErrorBoundary = RouteError`, so an unknown tool is the 404 line inside the office frame, which already walks the words.
- `public/words/en.json`, `es.json`: `app.sign-in-first` ("Sign in first." / "Inicie sesión primero."), the register of the other "Inicie sesión" rows. The walk reaches the sheets (`.sh-modal`), the toasts (`.sh-toasts`) and every page root marked `data-sh-words`, as it does for the role message. The Spanish is unreviewed by a Spanish speaker.

## Tests
- `tests/unit/debug-error-words.test.ts`: 4 tests. Before the fix all 4 failed (the h1 had no words root; "Sign in first." stayed English). After: 4 passed.
- `tests/e2e/debug-error-words.spec.ts`: `/nope` and `/tools/zzz` read "404 No encontrado" for a Spanish Owner, and "404 Not found" for a signed-out visitor.
- `tests/e2e/a4-office-links.spec.ts` and `a21-tools.spec.ts` unchanged and passing (the 404 check there is case-insensitive).

## Checks
See the task record `docs/tasks/debug-error-words.md`.

## Open items
- The old ErrorBoundary prints a stack trace for a non-response error (none was reachable in the walk).
- English-only strings seen in Spanish mode that belong to other pages: the Reports h1 "Reports and exports"; the canvass phone's "Up to date" and "Today: N doors"; the General contractor's Settings "What you can see about…"; the document page title "Roof Replacement Quote" and its tab title.
