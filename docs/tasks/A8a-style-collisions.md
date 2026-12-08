# A8a style-collision report

Written by `node tools/port/style-collisions.mjs` from the generated sheets (do not edit; `tests/unit/style-collisions-a8a.test.ts` fails when it is stale). The design files reuse class names with different rules, so each page's style block is its own sheet, `app/styles/pages/<File>.css`, loaded only on that page and after the shared sheets (`tokens.css`, `shell.css`, `kit.css`), in the order the design file has them (plan 1.1). The sample build loads exactly one page sheet per document (`app/sample/screen.tsx`), so the collisions below draw each page as its design file does; the pixel gate holds that.

| Page | Selectors in its sheet | Shared selectors it restyles | Shared selectors it repeats unchanged | Shared classes it restyles in its own rules | Other page sheets that give one of its selectors a different rule |
|---|---:|---:|---:|---:|---|
| SignIn | 36 | 3 | 0 | 3 | Artboard-brj7 1, Canvass-Phone 8, Customer-Link 5, Document 1, Field-Sales 10, Index 2, Maps 2, Pricebook 2, Project-Agreement 1, Project-Closeout 1, Project-Lead 1, Project-Materials 1, Project-Measure 1, Project-Payments 1, Project-Production 1, Reports 1, Settings 1, Survey2-Crew 10, Survey2-Project 2, Survey2-Quote 3, Tools 5 |
| Document | 41 | 5 | 0 | 8 | Canvass-Phone 4, Customer-Link 2, Field-Sales 5, Index 3, Maps 1, Pipeline 4, Pricebook 1, Project-Agreement 3, Project-Closeout 2, Project-Lead 2, Project-Materials 2, Project-Measure 2, Project-Payments 2, Project-Production 2, Settings 1, SignIn 1, Survey2-Crew 5, Survey2-Project 4, Survey2-Quote 1, Tools 3 |
| Customer-Link | 57 | 4 | 0 | 12 | Artboard-brj7 1, Canvass 2, Canvass-Phone 7, Document 2, Field-Sales 9, Index 1, Maps 2, Pipeline 4, Pricebook 1, Project-Agreement 4, Project-Payments 1, Project-Production 1, SignIn 5, Survey2-Crew 6, Survey2-Project 3, Survey2-Quote 2, Tools 5 |

What follows from it:

- **A page sheet that restyles a shared selector or class** changes that piece on its own page only, as the design file does there; the pixel gate holds it on each page. A shared piece is never restyled for every page from a page sheet.
- **Two page sheets with a different rule for one selector** must never be in one document. The sample build loads one page sheet per document and loads a new document to move to another page. No production route draws these pages yet (A8a changes no production address); the task that puts a page live loads its sheet on that route only, so a move between two office pages drops the last page's sheet.

## SignIn

Shared selectors its sheet restyles (3):

- `.sv-shell` (shell.css)
- `.sv-sidecol` (shell.css)
- `.sv-main` (shell.css)

Shared classes its own rules style (the rule's last compound names the class; rules per class): `.sv-main` 1 (shell.css), `.sv-shell` 1 (shell.css), `.sv-sidecol` 1 (shell.css).

Selectors another page sheet gives a different rule, by sheet (60 pairs):

- Artboard-brj7 (1): `.pg-go`
- Canvass-Phone (8): `.pg-phone`, `.pg-body`, `.pg-h1`, `.pg-h1:focus`, `.pg-lab`, `.pg-fld`, `.pg-pri`, `.pg-ok`
- Customer-Link (5): `.sv-main`, `.pg-phone`, `.pg-body`, `.pg-card`, `.pg-note`
- Document (1): `.sv-main`
- Field-Sales (10): `.pg-phone`, `.pg-body`, `.pg-logo`, `.pg-card`, `.pg-h1`, `.pg-h1:focus`, `.pg-sub`, `.pg-lab`, `.pg-fld`, `.pg-pri`
- Index (2): `.pg-sub`, `.pg-note`
- Maps (2): `.pg-card`, `.pg-link`
- Pricebook (2): `.pg-sub`, `.pg-note`
- Project-Agreement (1): `.pg-sub`
- Project-Closeout (1): `.pg-sub`
- Project-Lead (1): `.pg-ok`
- Project-Materials (1): `.pg-sub`
- Project-Measure (1): `.pg-sub`
- Project-Payments (1): `.pg-link`
- Project-Production (1): `.pg-sub`
- Reports (1): `.pg-sub`
- Settings (1): `.pg-sub`
- Survey2-Crew (10): `.pg-phone`, `.pg-body`, `.pg-logo`, `.pg-card`, `.pg-h1`, `.pg-h1:focus`, `.pg-sub`, `.pg-lab`, `.pg-fld`, `.pg-pri`
- Survey2-Project (2): `.pg-link`, `@media (hover:hover) and (pointer:fine) .pg-link:hover`
- Survey2-Quote (3): `.pg-sub`, `.pg-note`, `.pg-ok`
- Tools (5): `.pg-body`, `.pg-card`, `.pg-text`, `.pg-link`, `.pg-inl`

## Document

Shared selectors its sheet restyles (5):

- `.sv-shell` (shell.css)
- `.sv-sidecol` (shell.css)
- `.sv-main` (shell.css)
- `.kit-pp-signs` (kit.css)
- `.kit-perm` (shell.css)

Shared classes its own rules style (the rule's last compound names the class; rules per class): `.kit-perm` 1 (shell.css), `.kit-pp-head` 1 (kit.css), `.kit-pp-note` 1 (kit.css), `.kit-pp-signs` 1 (kit.css), `.sv-btn` 1 (shell.css), `.sv-main` 1 (shell.css), `.sv-shell` 1 (shell.css), `.sv-sidecol` 1 (shell.css).

Selectors another page sheet gives a different rule, by sheet (50 pairs):

- Canvass-Phone (4): `.sv-main`, `.pg-fp`, `.pg-why`, `.kit-perm`
- Customer-Link (2): `.sv-main`, `.pg-a`
- Field-Sales (5): `.sv-main`, `.pg-back`, `.pg-chip`, `.pg-acts`, `.kit-perm`
- Index (3): `.pg-chip`, `.pg-acts`, `.pg-why`
- Maps (1): `.pg-why`
- Pipeline (4): `.pg-bar`, `.pg-chip`, `.pg-why`, `.pg-ll`
- Pricebook (1): `.pg-why`
- Project-Agreement (3): `.pg-bar`, `.pg-acts`, `.pg-why`
- Project-Closeout (2): `.pg-acts`, `.pg-why`
- Project-Lead (2): `.pg-acts`, `.pg-why`
- Project-Materials (2): `.pg-acts`, `.pg-why`
- Project-Measure (2): `.pg-bar`, `.pg-acts`
- Project-Payments (2): `.pg-acts`, `.pg-a`
- Project-Production (2): `.pg-acts`, `.pg-why`
- Settings (1): `.pg-why`
- SignIn (1): `.sv-main`
- Survey2-Crew (5): `.sv-main`, `.pg-bar`, `.pg-chip`, `.pg-acts`, `.kit-perm`
- Survey2-Project (4): `.pg-bar`, `.pg-chip`, `.pg-acts`, `.pg-why`
- Survey2-Quote (1): `.pg-acts`
- Tools (3): `.pg-bar`, `.pg-chip`, `.pg-acts`

## Customer-Link

Shared selectors its sheet restyles (4):

- `.sv-shell` (shell.css)
- `.sv-sidecol` (shell.css)
- `.sv-main` (shell.css)
- `.kit-pp-signs` (kit.css)

Shared classes its own rules style (the rule's last compound names the class; rules per class): `.kit-opt` 1 (kit.css), `.kit-paper` 2 (kit.css), `.kit-pp-head` 1 (kit.css), `.kit-pp-note` 1 (kit.css), `.kit-pp-signs` 2 (kit.css), `.sh-acts` 1 (shell.css), `.sh-dlgh` 1 (shell.css), `.sh-modal` 1 (shell.css), `.sh-scrim` 1 (shell.css), `.sv-main` 1 (shell.css), `.sv-shell` 1 (shell.css), `.sv-sidecol` 1 (shell.css).

Selectors another page sheet gives a different rule, by sheet (56 pairs):

- Artboard-brj7 (1): `.pg-foot`
- Canvass (2): `.pg-row`, `.pg-foot`
- Canvass-Phone (7): `.sv-main`, `.pg-phone`, `.pg-top`, `.pg-body`, `.pg-row`, `.pg-btn`, `.pg-sheet`
- Document (2): `.sv-main`, `.pg-a`
- Field-Sales (9): `.sv-main`, `.pg-phone`, `.pg-top`, `.pg-body`, `.pg-lead`, `.pg-card`, `.pg-btn`, `.pg-steps`, `.pg-sum`
- Index (1): `.pg-note`
- Maps (2): `.pg-card`, `.pg-foot`
- Pipeline (4): `.pg-top`, `.pg-co`, `.pg-row`, `.pg-due`
- Pricebook (1): `.pg-note`
- Project-Agreement (4): `.pg-facts`, `.pg-row`, `.pg-done`, `.pg-pay`
- Project-Payments (1): `.pg-a`
- Project-Production (1): `.pg-co`
- SignIn (5): `.sv-main`, `.pg-phone`, `.pg-body`, `.pg-card`, `.pg-note`
- Survey2-Crew (6): `.sv-main`, `.pg-phone`, `.pg-top`, `.pg-body`, `.pg-card`, `.pg-btn`
- Survey2-Project (3): `.pg-top`, `.pg-row`, `.pg-done`
- Survey2-Quote (2): `.pg-note`, `.pg-big`
- Tools (5): `.pg-body`, `.pg-card`, `.pg-row`, `.pg-big`, `.pg-foot`
