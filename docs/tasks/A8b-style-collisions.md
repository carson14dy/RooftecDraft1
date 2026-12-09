# A8b style-collision report

Written by `node tools/port/style-collisions.mjs` from the generated sheets (do not edit; `tests/unit/style-collisions-a8b.test.ts` fails when it is stale). The design files reuse class names with different rules, so each page's style block is its own sheet, `app/styles/pages/<File>.css`, loaded only on that page and after the shared sheets (`tokens.css`, `shell.css`, `kit.css`), in the order the design file has them (plan 1.1). The sample build loads exactly one page sheet per document (`app/sample/screen.tsx`), so the collisions below draw each page as its design file does; the pixel gate holds that.

| Page | Selectors in its sheet | Shared selectors it restyles | Shared selectors it repeats unchanged | Shared classes it restyles in its own rules | Other page sheets that give one of its selectors a different rule |
|---|---:|---:|---:|---:|---|
| Field-Sales | 160 | 6 | 0 | 14 | Artboard-brj7 2, Canvass 6, Canvass-Phone 17, Customer-Link 9, Document 5, Index 4, Maps 8, Pipeline 5, Pricebook 5, Project-Agreement 8, Project-Closeout 4, Project-Lead 2, Project-Materials 9, Project-Measure 6, Project-Payments 5, Project-Production 5, Reports 4, Settings 3, SignIn 10, Survey2-Crew 26, Survey2-Project 13, Survey2-Quote 10, Tools 14 |
| Survey2-Crew | 137 | 5 | 0 | 12 | Artboard-brj7 1, Canvass 5, Canvass-Phone 14, Customer-Link 6, Document 5, Field-Sales 26, Index 4, Maps 7, Pipeline 5, Pricebook 4, Project-Agreement 6, Project-Closeout 3, Project-Lead 5, Project-Materials 8, Project-Measure 6, Project-Payments 6, Project-Production 4, Reports 3, Settings 3, SignIn 10, Survey2-Project 13, Survey2-Quote 10, Tools 21 |
| Canvass-Phone | 104 | 4 | 1 | 9 | Artboard-brj7 3, Canvass 3, Customer-Link 7, Document 4, Field-Sales 17, Index 3, Maps 2, Pipeline 6, Pricebook 3, Project-Agreement 5, Project-Closeout 3, Project-Lead 4, Project-Materials 3, Project-Measure 1, Project-Payments 1, Project-Production 3, Reports 2, Settings 4, SignIn 8, Survey2-Crew 14, Survey2-Project 9, Survey2-Quote 5, Tools 6 |

What follows from it:

- **A page sheet that restyles a shared selector or class** changes that piece on its own page only, as the design file does there; the pixel gate holds it on each page. A shared piece is never restyled for every page from a page sheet.
- **Two page sheets with a different rule for one selector** must never be in one document. The sample build loads one page sheet per document and loads a new document to move to another page. No production route draws these pages yet (A8b changes no production address); the task that puts a page live loads its sheet on that route only, so a move between two office pages drops the last page's sheet.

## Field-Sales

Shared selectors its sheet restyles (6):

- `.sv-shell` (shell.css)
- `.sv-sidecol` (shell.css)
- `.kit-perm` (shell.css)
- `.sv-main` (shell.css)
- `.sh-toasts` (shell.css)
- `.kit-pp-signs` (kit.css)

Shared classes its own rules style (the rule's last compound names the class; rules per class): `.is-done` 1 (shell.css), `.is-draft` 1 (kit.css), `.kit-act` 1 (shell.css), `.kit-paper` 2 (kit.css), `.kit-perm` 1 (shell.css), `.kit-pp-head` 1 (kit.css), `.kit-pp-note` 1 (kit.css), `.kit-pp-signs` 2 (kit.css), `.sh-dlgh` 1 (shell.css), `.sh-toasts` 1 (shell.css), `.sv-main` 1 (shell.css), `.sv-pi` 1 (shell.css), `.sv-shell` 1 (shell.css), `.sv-sidecol` 1 (shell.css).

Selectors another page sheet gives a different rule, by sheet (180 pairs):

- Artboard-brj7 (2): `.pg-hint`, `.pg-st`
- Canvass (6): `.pg-head`, `.pg-list`, `.pg-segb`, `.pg-seg`, `.pg-segb[aria-pressed="true"]`, `.pg-tiles`
- Canvass-Phone (17): `.pg-phone`, `.pg-top`, `.pg-pill`, `.pg-pill.is-off`, `.pg-me`, `.pg-av`, `.pg-body`, `.pg-h1`, `.pg-hint`, `.pg-ferr`, `.pg-btn`, `.pg-btn svg`, `.pg-tag`, `.pg-st`, `.pg-lab`, `.pg-fld`, `.pg-lock`
- Customer-Link (9): `.sv-main`, `.pg-phone`, `.pg-top`, `.pg-body`, `.pg-card`, `.pg-btn`, `.pg-lead`, `.pg-steps`, `.pg-sum`
- Document (5): `.kit-perm`, `.sv-main`, `.pg-back`, `.pg-acts`, `.pg-chip`
- Index (4): `.pg-sub`, `.pg-step`, `.pg-acts`, `.pg-chip`
- Maps (8): `.pg-head`, `.pg-card`, `.pg-warn`, `.pg-tab`, `.pg-tag`, `.pg-step`, `.pg-tiles`, `.pg-tabs`
- Pipeline (5): `.pg-top`, `.pg-av`, `.pg-seg`, `.pg-st`, `.pg-chip`
- Pricebook (5): `.pg-pill`, `.pg-sub`, `.pg-list`, `.pg-seg`, `.pg-tabs`
- Project-Agreement (8): `.pg-sub`, `.pg-list`, `.pg-meta`, `.pg-mono`, `.pg-tag`, `.pg-st`, `.pg-acts`, `.pg-lock`
- Project-Closeout (4): `.pg-sub`, `.pg-meta`, `.pg-acts`, `.pg-lock`
- Project-Lead (2): `.pg-meta`, `.pg-acts`
- Project-Materials (9): `.pg-menu`, `.pg-sub`, `.pg-meta`, `.pg-warn`, `.pg-fs`, `.pg-acts`, `.pg-tiles`, `.pg-tabs`, `.pg-hold`
- Project-Measure (6): `.pg-sub`, `.pg-meta`, `.pg-wide`, `.pg-seg`, `.pg-acts`, `.pg-lock`
- Project-Payments (5): `.pg-list`, `.pg-meta`, `.pg-acts`, `.pg-stat`, `.pg-lock`
- Project-Production (5): `.pg-sub`, `.pg-meta`, `.pg-acts`, `.pg-tiles`, `.pg-lock`
- Reports (4): `.pg-sub`, `.pg-tag`, `.pg-seg`, `.pg-tabs`
- Settings (3): `.pg-sub`, `.pg-warn`, `.pg-tag`
- SignIn (10): `.pg-phone`, `.pg-logo`, `.pg-body`, `.pg-h1`, `.pg-h1:focus`, `.pg-sub`, `.pg-card`, `.pg-pri`, `.pg-lab`, `.pg-fld`
- Survey2-Crew (26): `.pg-phone`, `.pg-top`, `.pg-me`, `.pg-av`, `.pg-head`, `.pg-h1`, `.pg-h2`, `.pg-list`, `.pg-meta`, `.pg-hint`, `.pg-warn`, `.pg-btn`, `.pg-tab`, `.pg-segb`, `.pg-seg`, `.pg-lab`, `textarea.pg-fld`, `.pg-fs legend`, `.pg-acts`, `.pg-acts .pg-btn`, `.pg-chip`, `.pg-chip svg`, `.pg-counts li`, `.pg-okline`, `.pg-tab[aria-current]`, `.pg-badge`
- Survey2-Project (13): `.pg-top`, `.pg-pill`, `.pg-av`, `.pg-meta`, `.pg-mono`, `.pg-tag`, `.pg-acts`, `.pg-draft`, `.pg-chip`, `.pg-tiles`, `.pg-thumb`, `.pg-thumb svg`, `.pg-lock`
- Survey2-Quote (10): `.pg-pill`, `.pg-head`, `.pg-sub`, `.pg-hrow`, `.pg-warn`, `.pg-fs`, `.pg-fs legend`, `.pg-two`, `.pg-acts`, `.pg-lock`
- Tools (14): `.pg-menu .sv-pi`, `.pg-body`, `.pg-head`, `.pg-card`, `.pg-list`, `.pg-saved`, `.pg-tab`, `.pg-seg`, `.pg-st`, `.pg-st.is-ok`, `.pg-acts`, `.pg-chip`, `.pg-tabs`, `.pg-tab svg`

## Survey2-Crew

Shared selectors its sheet restyles (5):

- `.sv-shell` (shell.css)
- `.sv-sidecol` (shell.css)
- `.kit-perm` (shell.css)
- `.sv-main` (shell.css)
- `.sh-toasts` (shell.css)

Shared classes its own rules style (the rule's last compound names the class; rules per class): `.is-failed` 2 (kit.css), `.is-on` 1 (shell.css), `.is-phone` 1 (kit.css), `.is-sent` 1 (kit.css), `.kit-perm` 1 (shell.css), `.kit-tst` 2 (kit.css), `.sh-toasts` 1 (shell.css), `.sv-main` 1 (shell.css), `.sv-pi` 1 (shell.css), `.sv-pri` 1 (shell.css), `.sv-shell` 1 (shell.css), `.sv-sidecol` 1 (shell.css).

Selectors another page sheet gives a different rule, by sheet (175 pairs):

- Artboard-brj7 (1): `.pg-hint`
- Canvass (5): `.pg-head`, `.pg-list`, `.pg-segb`, `.pg-seg`, `.pg-segb[aria-pressed="true"]`
- Canvass-Phone (14): `.pg-top`, `.pg-me`, `.pg-ban p`, `.pg-ban .pg-btn`, `.pg-body`, `.pg-h1`, `.pg-h2`, `.pg-ferr`, `.pg-btn`, `.pg-btn svg`, `.pg-lab`, `.pg-fld`, `.pg-h3`, `.pg-help th`
- Customer-Link (6): `.sv-main`, `.pg-phone`, `.pg-top`, `.pg-body`, `.pg-card`, `.pg-btn`
- Document (5): `.kit-perm`, `.sv-main`, `.pg-acts`, `.pg-chip`, `.pg-bar`
- Field-Sales (26): `.pg-phone`, `.pg-top`, `.pg-me`, `.pg-av`, `.pg-head`, `.pg-h1`, `.pg-h2`, `.pg-list`, `.pg-meta`, `.pg-hint`, `.pg-okline`, `.pg-warn`, `.pg-btn`, `.pg-acts`, `.pg-acts .pg-btn`, `.pg-tab`, `.pg-segb`, `.pg-chip`, `.pg-chip svg`, `.pg-seg`, `.pg-lab`, `textarea.pg-fld`, `.pg-fs legend`, `.pg-counts li`, `.pg-tab[aria-current]`, `.pg-badge`
- Index (4): `.pg-sub`, `.pg-acts`, `.pg-chip`, `.pg-q`
- Maps (7): `.pg-head`, `.pg-card`, `.pg-warn`, `.pg-tab`, `.pg-day`, `.pg-day b`, `.pg-tabs`
- Pipeline (5): `.pg-top`, `.pg-av`, `.pg-chip`, `.pg-bar`, `.pg-seg`
- Pricebook (4): `.pg-sub`, `.pg-list`, `.pg-seg`, `.pg-tabs`
- Project-Agreement (6): `.pg-sub`, `.pg-list`, `.pg-meta`, `.pg-mono`, `.pg-acts`, `.pg-bar`
- Project-Closeout (3): `.pg-sub`, `.pg-meta`, `.pg-acts`
- Project-Lead (5): `.pg-meta`, `.pg-acts`, `.pg-dl`, `.pg-dl dt`, `.pg-dl dd`
- Project-Materials (8): `.pg-menu`, `.pg-sub`, `.pg-meta`, `.pg-warn`, `.pg-acts`, `.pg-fs`, `.pg-dl`, `.pg-tabs`
- Project-Measure (6): `.pg-sub`, `.pg-meta`, `.pg-wide`, `.pg-acts`, `.pg-bar`, `.pg-seg`
- Project-Payments (6): `.pg-list`, `.pg-meta`, `.pg-acts`, `.pg-dl`, `.pg-dl dt`, `.pg-dl dd`
- Project-Production (4): `.pg-sub`, `.pg-meta`, `.pg-acts`, `.pg-scope`
- Reports (3): `.pg-sub`, `.pg-seg`, `.pg-tabs`
- Settings (3): `.pg-sub`, `.pg-warn`, `.pg-dl`
- SignIn (10): `.pg-phone`, `.pg-logo`, `.pg-body`, `.pg-h1`, `.pg-h1:focus`, `.pg-sub`, `.pg-card`, `.pg-pri`, `.pg-lab`, `.pg-fld`
- Survey2-Project (13): `.pg-top`, `.pg-av`, `.pg-meta`, `.pg-mono`, `.pg-acts`, `.pg-chip`, `.pg-bar`, `.pg-plan`, `.pg-plan-c`, `.pg-dl`, `.pg-dl dt`, `.pg-dl dd`, `.pg-h3`
- Survey2-Quote (10): `.pg-head`, `.pg-sub`, `.pg-hrow`, `.pg-warn`, `.pg-acts`, `.pg-plan`, `.pg-fs`, `.pg-fs legend`, `.pg-h3`, `.pg-q`
- Tools (21): `.pg-who`, `.pg-menu .sv-pi`, `.pg-body`, `.pg-head`, `.pg-card`, `.pg-list`, `.pg-acts`, `.pg-tab`, `.pg-chip`, `.pg-bar`, `.pg-key`, `.pg-key i`, `.pg-seg`, `.pg-dl`, `.pg-dl div`, `.pg-dl dt`, `.pg-dl dd`, `.pg-h3`, `.pg-q`, `.pg-tabs`, `.pg-tab svg`

## Canvass-Phone

Shared selectors its sheet restyles (4):

- `.sv-shell` (shell.css)
- `.sv-sidecol` (shell.css)
- `.kit-perm` (shell.css)
- `.sv-main` (shell.css)

Shared selectors its sheet repeats with the same rule (1): `@media (max-width:480px) html[data-sh-lock="1"] .sh-toasts`.

Shared classes its own rules style (the rule's last compound names the class; rules per class): `.kit-dot` 2 (kit.css), `.kit-perm` 1 (shell.css), `.kit-tile6` 1 (kit.css), `.kit-tiles6` 1 (kit.css), `.sh-toasts` 2 (shell.css), `.sv-main` 1 (shell.css), `.sv-pi` 1 (shell.css), `.sv-shell` 1 (shell.css), `.sv-sidecol` 1 (shell.css).

Selectors another page sheet gives a different rule, by sheet (116 pairs):

- Artboard-brj7 (3): `.pg-st`, `.pg-hint`, `.pg-rx`
- Canvass (3): `.pg-row`, `.pg-row .kit-dot`, `.pg-sec`
- Customer-Link (7): `.sv-main`, `.pg-phone`, `.pg-top`, `.pg-btn`, `.pg-body`, `.pg-row`, `.pg-sheet`
- Document (4): `.kit-perm`, `.sv-main`, `.pg-fp`, `.pg-why`
- Field-Sales (17): `.pg-phone`, `.pg-top`, `.pg-h1`, `.pg-pill`, `.pg-pill.is-off`, `.pg-me`, `.pg-av`, `.pg-btn`, `.pg-btn svg`, `.pg-st`, `.pg-body`, `.pg-hint`, `.pg-tag`, `.pg-lock`, `.pg-lab`, `.pg-fld`, `.pg-ferr`
- Index (3): `.pg-count`, `.pg-why`, `.pg-sec`
- Maps (2): `.pg-tag`, `.pg-why`
- Pipeline (6): `.pg-top`, `.pg-av`, `.pg-st`, `.pg-row`, `.pg-rx`, `.pg-why`
- Pricebook (3): `.pg-pill`, `.pg-why`, `.pg-sec`
- Project-Agreement (5): `.pg-st`, `.pg-row`, `.pg-tag`, `.pg-why`, `.pg-lock`
- Project-Closeout (3): `.pg-why`, `.pg-lock`, `.pg-hist`
- Project-Lead (4): `.pg-map`, `.pg-stl`, `.pg-why`, `.pg-ok`
- Project-Materials (3): `.pg-menu`, `.pg-why`, `.pg-hist`
- Project-Measure (1): `.pg-lock`
- Project-Payments (1): `.pg-lock`
- Project-Production (3): `.pg-why`, `.pg-lock`, `.pg-hist`
- Reports (2): `.pg-tag`, `.pg-sec`
- Settings (4): `.pg-count`, `.pg-tag`, `.pg-why`, `.pg-hist`
- SignIn (8): `.pg-phone`, `.pg-h1`, `.pg-h1:focus`, `.pg-pri`, `.pg-body`, `.pg-ok`, `.pg-lab`, `.pg-fld`
- Survey2-Crew (14): `.pg-top`, `.pg-h1`, `.pg-me`, `.pg-ban p`, `.pg-ban .pg-btn`, `.pg-btn`, `.pg-btn svg`, `.pg-body`, `.pg-h2`, `.pg-h3`, `.pg-lab`, `.pg-fld`, `.pg-ferr`, `.pg-help th`
- Survey2-Project (9): `.pg-top`, `.pg-pill`, `.pg-av`, `.pg-row`, `.pg-tag`, `.pg-why`, `.pg-lock`, `.pg-sec`, `.pg-h3`
- Survey2-Quote (5): `.pg-pill`, `.pg-lock`, `.pg-ok`, `.pg-h3`, `.pg-hist`
- Tools (6): `.pg-menu .sv-pi`, `.pg-st`, `.pg-body`, `.pg-count`, `.pg-row`, `.pg-h3`
