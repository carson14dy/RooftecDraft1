# Task record: A39a part 2, the screens already on main and the crew phone in Español

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A39a part 2 of the app plan (Stage 3): the words of the screens already on main, so a member whose language is Español sees them in Spanish: the crew phone (`/crew`) and the office old screens (pipeline, map, property, project, measurements, quote, agreement, payments, pricebook, settings, project-new, planned) |
| Approved | Carson DeYoung: working through the plan's tasks in order without stopping (2026-11-06). Rows W57, W58, W60 (sixteenth round, 2026-11-17). The split of A39a into two pull requests: the coordinating session under Carson's "just do recommended" (2026-12-08). The Spanish words stay a draft (Carson, 2026-11-18) |
| Goal | "A screen already on main gets its words in A39a" (plan 4.1, Words); a later screen is a new block of words and no new code |
| Branch | `claude/a39a-part2-screens`, cut from main at `3c912ad` |
| Migration number | none needed |
| Effort | Not measured |
| Wall clock | 2026-12-08. Not otherwise measured |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, no runtime translation, no package added. Model usage is Carson's own (CLAUDE.md) |
| Exit lines | Invariant 6 (unknown is never 0): passed for this task's rows (`words-screens.test`: every row with "unknown" reads "desconoc…", every "not entered" reads "sin dato", no row is 0). B1.5 and the other rev 17 lines: not touched, not run |
| Legal audit | None needed: no customer document, rule pack, clock or licence value is touched; paperwork wording (`paper.` rows) is left as it is, and the Spanish labels of the office screens are this task's own draft, not paperwork |

## What this task does

1. **The walk covers page bodies.** `WORD_ROOTS` (app/shell/words.ts) gains `[data-sh-words]`. `Shell` (the old office screens' frame) and the crew phone mark their root. Public pages carry no mark and are not walked.
2. **The old screens call the walk.** `app/shell/old-words.tsx`: `OldScreenWords`, rendered by `routes/_old-screens.tsx`, reads the member's language and company once from `GET /api/me` (`readWho`); with no answer at all (the crew phone offline) it uses the member the crew page saved in IndexedDB (`getMeta("me")`, which holds the whole `/api/me` answer); a 401 or 403 turns nothing; the public paths (`/sign-in`, `/set-password`, `/l`) are skipped. It then calls the same `useShellWords` as the office frame, so the word files, the company's changed words and the offline copies are the same.
3. **A line split around a value reads whole.** React draws `Quote {n} of {m}` as separate text nodes. The walk now looks the text pieces of one element up as one line (as it already did for the design's `span.sc-interp` pieces), and falls back to the pieces one by one when no row covers the whole line.
4. **The words.** 1,280 new `app.` rows in `public/words/en.json` and `es.json` (3,131 to 4,411 keys, every key with its twin), found by reading the fixed text of every JSX line, attribute, conditional and notice of the in-scope files (`tests/support/jsx-words.ts`). Where A39a put its six `app.` rows: the two word files; `fixtures/canvas/registry.ts` is untouched. A row whose English already matched a design row was not added. A line with a value is a `{1}` pattern row; a count is `{1#}` (digits only), so typed text such as "Dashboard of the day" is never read as a pattern. Money, numbers, job numbers and clock values go through the markers exactly as they are. No sample name or job number is in any row (`words:check` and `words-screens.test` check).

## Tests

| Test | Where |
|---|---|
| Every fixed word of the in-scope files (about 1,500 lines, 1,024 distinct before this task) has a row or reads the same on purpose (a brand, a code, a file kind: nine named exceptions) | `words-screens.test` (source sweep) |
| The real markup of `/crew` (the page as drawn), the old screens' shell for four titles, the project tabs for both roles, every state panel and every planned page, walked as a member with Español: no English fixed word left; "Online · 0 waiting" reads "Con conexión · 0 en espera" | `words-screens.test` |
| English draws as written: the walk changes no text and no attribute on the crew page and the shell | `words-screens.test` |
| Typed text stays as typed; money, numbers and job numbers are the same; unknown is "desconocido" and not entered "sin dato", never 0; no sample name; no job number in a row; dollar amounts equal in both languages | `words-screens.test`, `words.test` |
| `/crew` offline: the member comes from the saved copy when there is no answer, and nobody when signed out; both word files and the changed words load offline from the service worker's cache (A39a, unchanged: `public/sw.js` already keeps `/words/*.json`) | `words-screens.test` (`readWho`), `words.test` (the service worker) |

## Files

New: `app/shell/old-words.tsx`, `tests/unit/words-screens.test.ts`, `tests/support/jsx-words.ts`, this record.
Changed: `app/shell/words.ts`, `app/routes/_old-screens.tsx`, `app/components/Shell.tsx` (one attribute), `app/routes/crew.tsx` (one attribute), `public/words/en.json`, `public/words/es.json`, `CHANGELOG.md`, `CURRENT_STATE.md`.
Not changed: `fixtures/canvas/registry.ts`, `app/ui/`, `tools/port/`, `design/`, `packages/domain/`, `server/`, `db/`, `public/sw.js`, `scripts/words-check.mjs`, any file under `tests/visual/goldens`, any golden fixture value, `package.json`, `package-lock.json`.

## Checks (local, 2026-12-08)

| Check | Result |
|---|---|
| `npm run typecheck` | passed |
| `npm test` | 158 files: 157 passed, 1 skipped; 2,934 tests passed, 5 skipped, 1 todo (new: `words-screens.test`, 13 tests) |
| `npm run words:check` | passed: 4,411 keys in English, 4,411 in Español, every key has its twin |
| `npm run port:check`, `npm run port:verify-canvas` | passed |
| `npm run licenses:check` | passed (182 production packages, no copyleft) |
| `npm run secrets:check` | passed (1,338 files) |
| `npm run build`, `npm run draft:check:prod`, `tests/unit/client-bundle.test.ts` | passed (167 files, 11 sentinels; no sample name or job number in the build) |
| End-to-end (Playwright, `t8-photos`) | not run: it needs PostgreSQL (`DATABASE_URL`) and there is no Docker daemon or database in this working copy. The page's markup and behaviour with English are covered by the unit walk |
| Pixel gate and canvas checks | not run: no pinned browser image; neither reads the routes this task changes |
| Golden pictures and fixtures | none changed, none made |

## Left in English, and why

- The public pages: sign-in, set-password, the customer's link (A8a, A32, A49).
- Paperwork (`paper.` rows): a stored version, not a word.
- What a person typed (names, addresses, notes, reasons), and values (money, numbers, job numbers, clock values, SKUs, hashes, coordinates).
- What the server writes: the text of an error or notice that comes back from the API (`ApiError.message`) is shown as the server wrote it.
- Stored text saved as a value: the default text of the measurement source fields ("Tape on the roof") and the lead note default are stored as data, not drawn labels.
- Page titles in `<title>` (the walk reads the page body).

## Uncertain, and for Carson or the next session

- **Spanish is this task's own draft, 1,280 rows, unchecked by a person who reads Spanish** (CURRENT_STATE marker). Rows use the formal "usted" the design's words use.
- **Some lines that React builds in pieces around a conditional word read stiffly** (a plural word or an adjective in its own piece, for example the Canvass panel's "N residential buildings with those statuses"): the pieces are translated one by one because the whole line is not one text node, so the Spanish word order follows the English. Whole-line rows were added for the common ones (counts, the map summary, the recipe line, the agreement subtitle, the crew photo errors). A later screen task that replaces a screen writes its sentences whole.
- **A loose pattern row can read typed text.** Counts use `{1#}` (digits only); the rest are anchored on fixed words. A typed text that equals a row's English exactly is turned (as in the design's own lookup).
- **The first paint is English, then turns** (the walk runs in the browser after the words load), as in A39a.
- `npm run test:e2e` for the crew page was not run (see Checks).

## Fix round (review blocker and should-fixes)

- **Loose patterns.** 50 pattern rows whose fixed text could match typed text ("Mark {1} {2}", "Edit {1}", "to {1}", "{1}: {2} of {3}", "Note: {1}", "Status: {1}" and the like) were dropped, and their lines read English; counts and money became digits-only markers (`{1#}`, `${1#}`). Rule, tested: a free `{n}` needs 10 fixed letters, or a leading punctuation mark, or a digits-only first value; six named short phrases are allowed. 41 source lines are listed in the test as English on purpose.
- **Typed text.** `data-sh-nw` on addresses, titles, crumbs, next actions, job and company names, section names and photo names (pipeline, property, project pages, crew, shell). One design row ("Day {1#} {2}") still reads typed text that begins "Day 2 ...", so such a text must sit in a marked element.
- **Sign-out** on the old screens forgets the changed words and the saved language; the language fallback is only for `/crew` with no answer, kept apart from the photo-owner record; office screens with no answer read English. The walk skips `textarea`. Not done: a piece React empties after the walk blanked it.

## Re-check (2026-12-13, no build)

A later lane was sent to build this task again. This task is pull request 66, merged 2026-12-08, and A39a part 1 is pull request 63. Nothing was rebuilt. The row C5 lines in `docs/plan/open-items.md` that still read English come from the design's sample logic (`app/ui/legacy/*.logic.ts`, sample build only), not from a live screen. Wall clock, effort and waits: not measured. Cost $0. Note: `docs/changes/2026-12-13-A39a-2-recheck.md`.
