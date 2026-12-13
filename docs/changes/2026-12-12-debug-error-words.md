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

## Checked on screen (coordinator, 2026-12-13, production build of this branch with main merged)
- The General contractor and the Owner, language Español: on Tools, Tasks, with the session cleared before Add, the page shows "Inicie sesión primero." and not "Sign in first.". `/nope` shows "404 No encontrado".

## Open items from the same debug lane's customer-page walk (for Carson; not fixed, product decisions)
- **The quote link asks the customer to sign.** A quote link (`/l`, purpose "documents") says "Print, sign and return as your contractor asks - pending counsel." (`app/routes/link.tsx:315-319`), and so will invoice and receipt links. `tests/e2e/t13-review-link.spec.ts:168` keeps this line on purpose for a quote. Does a customer sign a quote, an invoice or a receipt?
- **The stored document's title stays English in Spanish mode.** `/documents/:id` shows the stored title ("Roof Replacement Quote") and the tab title "Document · Rooftec" in English while the page's own words are Spanish (`app/pages/document/bag.ts:147`, `server/document-rows.ts:28-40`, `app/routes/document.tsx:16`).
- **Two company names reach the customer.** The quote paper prints the company's trade name (`server/quotes.ts:520`); the `/l` page, the text message and the agreement print the legal name.
- **A Spanish sale gets English papers.** For a job with sales language Español, the quote paper, the text message and the `/l` page are English; rule W40 holds only the agreement, the notice and the receipt (`server/agreements.ts:494-502`), so this matches the plan as written.
- **A short token gets the wrong message.** A link token under 20 characters says "Open that link again" instead of "This link is not available" (`app/routes/link.tsx:116`). Cosmetic.
- Clean in that walk: only measured or entered values print on the quote (R8); the API refuses an inferred pitch; an unknown pitch or area prints "not measured"; another company's Owner gets "not on file" and 404; the `/l` page's no-token, fake-token, revoked and expired states each say so; no sideways scroll at 390 px; print shows only the paper.
