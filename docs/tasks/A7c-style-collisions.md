# A7c style-collision report

Written by `node tools/port/style-collisions.mjs` from the generated sheets (do not edit; `tests/unit/style-collisions-a7c.test.ts` fails when it is stale). The design files reuse class names with different rules, so each page's style block is its own sheet, `app/styles/pages/<File>.css`, loaded only on that page and after the shared sheets (`tokens.css`, `shell.css`, `kit.css`), in the order the design file has them (plan 1.1). The sample build loads exactly one page sheet per document (`app/sample/screen.tsx`), so the collisions below draw each page as its design file does; the pixel gate holds that.

| Page | Selectors in its sheet | Shared selectors it restyles | Shared selectors it repeats unchanged | Shared classes it restyles in its own rules | Other page sheets that give one of its selectors a different rule |
|---|---:|---:|---:|---:|---|
| Maps | 107 | 0 | 0 | 9 | Artboard-brj7 3, Canvass 8, Canvass-Phone 2, Customer-Link 2, Document 1, Field-Sales 8, Index 2, Pipeline 1, Pricebook 2, Project-Agreement 3, Project-Closeout 2, Project-Lead 1, Project-Materials 5, Project-Measure 1, Project-Payments 3, Project-Production 3, Reports 2, Settings 3, SignIn 2, Survey2-Crew 7, Survey2-Project 6, Survey2-Quote 3, Tools 10 |
| Canvass | 69 | 0 | 0 | 12 | Artboard-brj7 3, Canvass-Phone 3, Customer-Link 2, Field-Sales 6, Index 1, Maps 8, Pipeline 3, Pricebook 3, Project-Agreement 4, Project-Closeout 2, Project-Materials 3, Project-Measure 3, Project-Payments 2, Project-Production 3, Reports 2, Settings 1, Survey2-Crew 5, Survey2-Project 6, Survey2-Quote 3, Tools 6 |
| Canvass-Phone | 104 | 4 | 1 | 9 | Artboard-brj7 3, Canvass 3, Customer-Link 7, Document 4, Field-Sales 17, Index 3, Maps 2, Pipeline 6, Pricebook 3, Project-Agreement 5, Project-Closeout 3, Project-Lead 4, Project-Materials 3, Project-Measure 1, Project-Payments 1, Project-Production 3, Reports 2, Settings 4, SignIn 8, Survey2-Crew 14, Survey2-Project 9, Survey2-Quote 5, Tools 6 |
| Pricebook | 70 | 0 | 0 | 6 | Artboard-brj7 1, Canvass 3, Canvass-Phone 3, Customer-Link 1, Document 1, Field-Sales 5, Index 8, Maps 2, Pipeline 4, Project-Agreement 4, Project-Closeout 5, Project-Lead 1, Project-Materials 10, Project-Measure 9, Project-Payments 2, Project-Production 2, Reports 7, Settings 10, SignIn 2, Survey2-Crew 4, Survey2-Project 4, Survey2-Quote 5, Tools 3 |

What follows from it:

- **A page sheet that restyles a shared selector or class** changes that piece on its own page only, as the design file does there; the pixel gate holds it on each page. A shared piece is never restyled for every page from a page sheet.
- **Two page sheets with a different rule for one selector** must never be in one document. The sample build loads one page sheet per document and loads a new document to move to another page. No production route draws these pages yet (A7c changes no production address); the task that puts a page live loads its sheet on that route only, so a move between two office pages drops the last page's sheet.

## Maps

No selector of its sheet is a selector of a shared sheet: every rule is the page's own.

Shared classes its own rules style (the rule's last compound names the class; rules per class): `.is-sel` 1 (kit.css), `.kit-dot` 2 (kit.css), `.kit-mapk` 1 (kit.css), `.kit-mark` 2 (kit.css), `.kit-mbox` 2 (kit.css), `.kit-mcap` 3 (kit.css), `.kit-mtools` 1 (kit.css), `.sv-fld` 1 (shell.css), `.sv-num` 1 (shell.css).

Selectors another page sheet gives a different rule, by sheet (80 pairs):

- Artboard-brj7 (3): `.pg-kind`, `.pg-empty`, `.pg-foot`
- Canvass (8): `.pg-left`, `.pg-mapcol`, `@media (min-width:601px) .pg-mapwrap .kit-mbox`, `@media (max-width:820px) .pg-mapcol`, `@media (max-width:820px) .pg-left`, `.pg-tiles`, `.pg-tile`, `.pg-tile[aria-pressed="true"]`
- Canvass-Phone (2): `.pg-why`, `.pg-tag`
- Customer-Link (2): `.pg-card`, `.pg-foot`
- Document (1): `.pg-why`
- Field-Sales (8): `.pg-head`, `.pg-tabs`, `.pg-tab`, `.pg-card`, `.pg-step`, `.pg-warn`, `.pg-tiles`, `.pg-tag`
- Index (2): `.pg-step`, `.pg-why`
- Pipeline (1): `.pg-why`
- Pricebook (2): `.pg-tabs`, `.pg-why`
- Project-Agreement (3): `.pg-days`, `.pg-why`, `.pg-tag`
- Project-Closeout (2): `.pg-tile`, `.pg-why`
- Project-Lead (1): `.pg-why`
- Project-Materials (5): `.pg-tabs`, `.pg-warn`, `.pg-tiles`, `.pg-tile`, `.pg-why`
- Project-Measure (1): `.pg-empty`
- Project-Payments (3): `.pg-sr`, `.pg-box`, `.pg-link`
- Project-Production (3): `.pg-tiles`, `.pg-tile`, `.pg-why`
- Reports (2): `.pg-tabs`, `.pg-tag`
- Settings (3): `.pg-warn`, `.pg-why`, `.pg-tag`
- SignIn (2): `.pg-card`, `.pg-link`
- Survey2-Crew (7): `.pg-head`, `.pg-tabs`, `.pg-tab`, `.pg-card`, `.pg-warn`, `.pg-day`, `.pg-day b`
- Survey2-Project (6): `.pg-tiles`, `.pg-tile`, `.pg-days`, `.pg-link`, `.pg-why`, `.pg-tag`
- Survey2-Quote (3): `.pg-head`, `.pg-warn`, `.pg-tile`
- Tools (10): `.pg-head`, `.pg-title`, `.pg-search`, `.pg-tabs`, `.pg-tab`, `.pg-tab[aria-selected="true"]`, `.pg-card`, `.pg-foot`, `.pg-days`, `.pg-link`

## Canvass

No selector of its sheet is a selector of a shared sheet: every rule is the page's own.

Shared classes its own rules style (the rule's last compound names the class; rules per class): `.is-cur` 1 (kit.css), `.kit-dot` 10 (kit.css), `.kit-mapk` 1 (kit.css), `.kit-mbox` 2 (kit.css), `.kit-s0` 1 (kit.css), `.kit-s1` 1 (kit.css), `.kit-s2` 1 (kit.css), `.kit-s3` 1 (kit.css), `.kit-s4` 1 (kit.css), `.kit-s5` 1 (kit.css), `.kit-s6` 1 (kit.css), `.sv-fld` 2 (shell.css).

Selectors another page sheet gives a different rule, by sheet (69 pairs):

- Artboard-brj7 (3): `.pg-rl`, `.pg-empty`, `.pg-foot`
- Canvass-Phone (3): `.pg-sec`, `.pg-row .kit-dot`, `.pg-row`
- Customer-Link (2): `.pg-row`, `.pg-foot`
- Field-Sales (6): `.pg-head`, `.pg-seg`, `.pg-segb`, `.pg-segb[aria-pressed="true"]`, `.pg-tiles`, `.pg-list`
- Index (1): `.pg-sec`
- Maps (8): `.pg-left`, `.pg-tiles`, `.pg-tile`, `.pg-tile[aria-pressed="true"]`, `.pg-mapcol`, `@media (min-width:601px) .pg-mapwrap .kit-mbox`, `@media (max-width:820px) .pg-mapcol`, `@media (max-width:820px) .pg-left`
- Pipeline (3): `.pg-seg`, `.pg-row`, `.pg-rm`
- Pricebook (3): `.pg-sec`, `.pg-seg`, `.pg-list`
- Project-Agreement (4): `.pg-line`, `.pg-list`, `.pg-row`, `.pg-rl`
- Project-Closeout (2): `.pg-line`, `.pg-tile`
- Project-Materials (3): `.pg-line`, `.pg-tiles`, `.pg-tile`
- Project-Measure (3): `.pg-seg`, `.pg-line`, `.pg-empty`
- Project-Payments (2): `.pg-line`, `.pg-list`
- Project-Production (3): `.pg-line`, `.pg-tiles`, `.pg-tile`
- Reports (2): `.pg-sec`, `.pg-seg`
- Settings (1): `.pg-rl`
- Survey2-Crew (5): `.pg-head`, `.pg-seg`, `.pg-segb`, `.pg-segb[aria-pressed="true"]`, `.pg-list`
- Survey2-Project (6): `.pg-sec`, `.pg-tiles`, `.pg-tile`, `.pg-row`, `.pg-rl`, `@media (hover:hover) and (pointer:fine) .pg-tile:hover`
- Survey2-Quote (3): `.pg-head`, `.pg-line`, `.pg-tile`
- Tools (6): `.pg-head`, `.pg-title`, `.pg-seg`, `.pg-list`, `.pg-row`, `.pg-foot`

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

## Pricebook

No selector of its sheet is a selector of a shared sheet: every rule is the page's own.

Shared classes its own rules style (the rule's last compound names the class; rules per class): `.is-unk` 1 (kit.css), `.kit-act` 1 (shell.css), `.rt-sw` 8 (shell.css), `.sh-off` 1 (shell.css), `.sh-tab` 2 (shell.css), `.sv-h3` 1 (shell.css).

Selectors another page sheet gives a different rule, by sheet (96 pairs):

- Artboard-brj7 (1): `.pg-ra`
- Canvass (3): `.pg-sec`, `.pg-seg`, `.pg-list`
- Canvass-Phone (3): `.pg-why`, `.pg-sec`, `.pg-pill`
- Customer-Link (1): `.pg-note`
- Document (1): `.pg-why`
- Field-Sales (5): `.pg-tabs`, `.pg-seg`, `.pg-sub`, `.pg-pill`, `.pg-list`
- Index (8): `.pg-why`, `.pg-note`, `.pg-tw .sv-t th`, `.pg-tw .sv-t td`, `.pg-tw .sv-t tbody th`, `.pg-tw .sv-t thead th:first-child`, `.pg-lk`, `@media (pointer:coarse) .pg-lk`
- Maps (2): `.pg-why`, `.pg-tabs`
- Pipeline (4): `.pg-why`, `.pg-seg`, `.pg-tw`, `.pg-ra`
- Project-Agreement (4): `.pg-why`, `.pg-sub`, `.pg-cap`, `.pg-list`
- Project-Closeout (5): `.pg-why`, `.pg-tw`, `.pg-sub`, `.pg-ra`, `.pg-sn`
- Project-Lead (1): `.pg-why`
- Project-Materials (10): `.pg-why`, `.pg-nw`, `.pg-tabs`, `.pg-tw`, `.pg-tw .sv-t th`, `.pg-tw .sv-t td`, `.pg-tw .sv-t tbody th`, `.pg-sub`, `.pg-tv`, `.pg-wrap`
- Project-Measure (9): `.pg-seg`, `.pg-tw`, `.pg-tw .sv-t th`, `.pg-tw .sv-t td`, `.pg-tw .sv-t tbody th`, `.pg-sub`, `.pg-lk`, `.pg-hl`, `.pg-wrap`
- Project-Payments (2): `.pg-prop`, `.pg-list`
- Project-Production (2): `.pg-why`, `.pg-sub`
- Reports (7): `.pg-tw .sv-t th`, `.pg-tw .sv-t td`, `.pg-tw .sv-t tbody th`, `.pg-tw .sv-t thead th:first-child`, `.pg-lk`, `.pg-cap`, `@media (pointer:coarse) .pg-lk`
- Settings (10): `.pg-hd`, `.pg-why`, `.pg-nw`, `.pg-tw`, `.pg-tw .sv-t th`, `.pg-tw .sv-t td`, `.pg-tw .sv-t tbody th`, `.pg-lk`, `.pg-rv`, `@media (pointer:coarse) .pg-lk`
- SignIn (2): `.pg-note`, `.pg-sub`
- Survey2-Crew (4): `.pg-tabs`, `.pg-seg`, `.pg-sub`, `.pg-list`
- Survey2-Project (4): `.pg-why`, `.pg-sec`, `.pg-tw`, `.pg-pill`
- Survey2-Quote (5): `.pg-note`, `.pg-tw`, `.pg-sub`, `.pg-pill`, `.pg-hl`
- Tools (3): `.pg-tabs`, `.pg-seg`, `.pg-list`
