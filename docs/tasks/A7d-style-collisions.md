# A7d style-collision report

Written by `node tools/port/style-collisions.mjs` from the generated sheets (do not edit; `tests/unit/style-collisions-a7d.test.ts` fails when it is stale). The design files reuse class names with different rules, so each page's style block is its own sheet, `app/styles/pages/<File>.css`, loaded only on that page and after the shared sheets (`tokens.css`, `shell.css`, `kit.css`), in the order the design file has them (plan 1.1). The sample build loads exactly one page sheet per document (`app/sample/screen.tsx`), so the collisions below draw each page as its design file does; the pixel gate holds that.

| Page | Selectors in its sheet | Shared selectors it restyles | Shared selectors it repeats unchanged | Shared classes it restyles in its own rules | Other page sheets that give one of its selectors a different rule |
|---|---:|---:|---:|---:|---|
| Tools | 234 | 0 | 0 | 12 | Artboard-brj7 4, Canvass 6, Canvass-Phone 6, Customer-Link 5, Document 3, Field-Sales 14, Index 6, Maps 10, Pipeline 9, Pricebook 3, Project-Agreement 9, Project-Closeout 2, Project-Lead 8, Project-Materials 5, Project-Measure 8, Project-Payments 6, Project-Production 3, Reports 3, Settings 2, SignIn 5, Survey2-Crew 21, Survey2-Project 16, Survey2-Quote 5 |
| TeamHub | 199 | 0 | 0 | 4 | Artboard-brj7 1, TeamHub-People 2 |
| TeamHub-Customers | 199 | 0 | 0 | 4 | Artboard-brj7 1, TeamHub-People 2 |
| TeamHub-People | 120 | 0 | 0 | 2 | Artboard-brj7 1, CustomerDrawer 2, TeamHub 2, TeamHub-Customers 2 |
| CustomerDrawer | 230 | 0 | 0 | 4 | Artboard-brj7 1, TeamHub-People 2 |
| Index | 56 | 0 | 0 | 1 | Artboard-brj7 3, Canvass 1, Canvass-Phone 3, Customer-Link 1, Document 3, Field-Sales 4, Maps 2, Pipeline 4, Pricebook 8, Project-Agreement 4, Project-Closeout 4, Project-Lead 4, Project-Materials 8, Project-Measure 10, Project-Payments 2, Project-Production 4, Reports 4, Settings 10, SignIn 2, Survey2-Crew 4, Survey2-Project 10, Survey2-Quote 6, Tools 6 |

What follows from it:

- **A page sheet that restyles a shared selector or class** changes that piece on its own page only, as the design file does there; the pixel gate holds it on each page. A shared piece is never restyled for every page from a page sheet.
- **Two page sheets with a different rule for one selector** must never be in one document. The sample build loads one page sheet per document and loads a new document to move to another page. No production route draws these pages yet (A7d changes no production address); the task that puts a page live loads its sheet on that route only, so a move between two office pages drops the last page's sheet.

## Tools

No selector of its sheet is a selector of a shared sheet: every rule is the page's own.

Shared classes its own rules style (the rule's last compound names the class; rules per class): `.is-done` 1 (shell.css), `.is-today` 1 (shell.css), `.rt-dn` 1 (shell.css), `.rt-in` 8 (shell.css), `.rt-sh` 1 (shell.css), `.rt-tx` 1 (shell.css), `.rt-up` 1 (shell.css), `.sv-err` 1 (shell.css), `.sv-f` 1 (shell.css), `.sv-num` 1 (shell.css), `.sv-pi` 2 (shell.css), `.sv-sub` 5 (shell.css).

Selectors another page sheet gives a different rule, by sheet (159 pairs):

- Artboard-brj7 (4): `.pg-sw`, `.pg-st`, `.pg-foot`, `.pg-mrow`
- Canvass (6): `.pg-head`, `.pg-row`, `.pg-seg`, `.pg-list`, `.pg-title`, `.pg-foot`
- Canvass-Phone (6): `.pg-row`, `.pg-count`, `.pg-st`, `.pg-body`, `.pg-h3`, `.pg-menu .sv-pi`
- Customer-Link (5): `.pg-card`, `.pg-row`, `.pg-body`, `.pg-foot`, `.pg-big`
- Document (3): `.pg-acts`, `.pg-chip`, `.pg-bar`
- Field-Sales (14): `.pg-head`, `.pg-tabs`, `.pg-tab`, `.pg-tab svg`, `.pg-card`, `.pg-seg`, `.pg-acts`, `.pg-list`, `.pg-chip`, `.pg-st`, `.pg-st.is-ok`, `.pg-saved`, `.pg-body`, `.pg-menu .sv-pi`
- Index (6): `.pg-count`, `.pg-acts`, `.pg-chips`, `.pg-chip`, `.pg-fb`, `.pg-q`
- Maps (10): `.pg-head`, `.pg-tabs`, `.pg-tab`, `.pg-tab[aria-selected="true"]`, `.pg-card`, `.pg-link`, `.pg-days`, `.pg-search`, `.pg-title`, `.pg-foot`
- Pipeline (9): `.pg-row`, `.pg-seg`, `.pg-seg button`, `.pg-col`, `.pg-chips`, `.pg-chip`, `.pg-st`, `.pg-bar`, `@media (hover:hover) and (pointer:fine) .pg-chip:hover`
- Pricebook (3): `.pg-tabs`, `.pg-seg`, `.pg-list`
- Project-Agreement (9): `.pg-grid`, `.pg-row`, `.pg-acts`, `.pg-list`, `.pg-days`, `.pg-st`, `.pg-doc`, `.pg-bar`, `.pg-chart`
- Project-Closeout (2): `.pg-grid`, `.pg-acts`
- Project-Lead (8): `.pg-grid`, `.pg-g2`, `.pg-acts`, `.pg-col`, `.pg-dl`, `.pg-dl dt`, `.pg-dl dd`, `.pg-wait`
- Project-Materials (5): `.pg-tabs`, `.pg-panel`, `.pg-grid`, `.pg-acts`, `.pg-dl`
- Project-Measure (8): `.pg-grid`, `.pg-g2`, `.pg-g3`, `.pg-seg`, `.pg-acts`, `.pg-ev`, `.pg-bar`, `.pg-mt`
- Project-Payments (6): `.pg-acts`, `.pg-list`, `.pg-link`, `.pg-dl`, `.pg-dl dt`, `.pg-dl dd`
- Project-Production (3): `.pg-grid`, `.pg-g3`, `.pg-acts`
- Reports (3): `.pg-tabs`, `.pg-seg`, `.pg-ev`
- Settings (2): `.pg-count`, `.pg-dl`
- SignIn (5): `.pg-card`, `.pg-link`, `.pg-body`, `.pg-inl`, `.pg-text`
- Survey2-Crew (21): `.pg-head`, `.pg-tabs`, `.pg-tab`, `.pg-tab svg`, `.pg-card`, `.pg-seg`, `.pg-acts`, `.pg-list`, `.pg-chip`, `.pg-key`, `.pg-key i`, `.pg-dl`, `.pg-dl div`, `.pg-dl dt`, `.pg-dl dd`, `.pg-bar`, `.pg-body`, `.pg-h3`, `.pg-q`, `.pg-who`, `.pg-menu .sv-pi`
- Survey2-Project (16): `.pg-grid`, `.pg-row`, `.pg-acts`, `.pg-link`, `.pg-chips`, `.pg-chip`, `.pg-days`, `.pg-dl`, `.pg-dl dt`, `.pg-dl dd`, `.pg-bar`, `.pg-h3`, `.pg-chart`, `.pg-wait`, `@media (hover:hover) and (pointer:fine) .pg-chip:hover`, `@media (pointer:coarse) .pg-chip`
- Survey2-Quote (5): `.pg-head`, `.pg-acts`, `.pg-h3`, `.pg-q`, `.pg-big`

## TeamHub

No selector of its sheet is a selector of a shared sheet: every rule is the page's own.

Shared classes its own rules style (the rule's last compound names the class; rules per class): `.is-unk` 1 (kit.css), `.rt-sw` 9 (shell.css), `.sh-dlg` 1 (shell.css), `.sv-in` 2 (shell.css).

Selectors another page sheet gives a different rule, by sheet (3 pairs):

- Artboard-brj7 (1): `.sv-seg`
- TeamHub-People (2): `.th-pane`, `.th-rt`

## TeamHub-Customers

No selector of its sheet is a selector of a shared sheet: every rule is the page's own.

Shared classes its own rules style (the rule's last compound names the class; rules per class): `.is-unk` 1 (kit.css), `.rt-sw` 9 (shell.css), `.sh-dlg` 1 (shell.css), `.sv-in` 2 (shell.css).

Selectors another page sheet gives a different rule, by sheet (3 pairs):

- Artboard-brj7 (1): `.sv-seg`
- TeamHub-People (2): `.th-pane`, `.th-rt`

## TeamHub-People

No selector of its sheet is a selector of a shared sheet: every rule is the page's own.

Shared classes its own rules style (the rule's last compound names the class; rules per class): `.kit-p` 4 (kit.css), `.rt-sw` 9 (shell.css).

Selectors another page sheet gives a different rule, by sheet (7 pairs):

- Artboard-brj7 (1): `.sv-seg`
- CustomerDrawer (2): `.th-pane`, `.th-rt`
- TeamHub (2): `.th-pane`, `.th-rt`
- TeamHub-Customers (2): `.th-pane`, `.th-rt`

## CustomerDrawer

No selector of its sheet is a selector of a shared sheet: every rule is the page's own.

Shared classes its own rules style (the rule's last compound names the class; rules per class): `.is-unk` 1 (kit.css), `.rt-sw` 9 (shell.css), `.sh-dlg` 1 (shell.css), `.sv-in` 2 (shell.css).

Selectors another page sheet gives a different rule, by sheet (3 pairs):

- Artboard-brj7 (1): `.sv-seg`
- TeamHub-People (2): `.th-pane`, `.th-rt`

## Index

No selector of its sheet is a selector of a shared sheet: every rule is the page's own.

Shared classes its own rules style (the rule's last compound names the class; rules per class): `.sv-lab` 2 (shell.css).

Selectors another page sheet gives a different rule, by sheet (107 pairs):

- Artboard-brj7 (3): `.pg-sort`, `@media (hover:hover) and (pointer:fine) .pg-sort:hover`, `@media (pointer:coarse) .pg-sort`
- Canvass (1): `.pg-sec`
- Canvass-Phone (3): `.pg-count`, `.pg-sec`, `.pg-why`
- Customer-Link (1): `.pg-note`
- Document (3): `.pg-chip`, `.pg-acts`, `.pg-why`
- Field-Sales (4): `.pg-chip`, `.pg-sub`, `.pg-step`, `.pg-acts`
- Maps (2): `.pg-step`, `.pg-why`
- Pipeline (4): `.pg-chips`, `.pg-chip`, `.pg-tw`, `.pg-why`
- Pricebook (8): `.pg-tw .sv-t th`, `.pg-tw .sv-t td`, `.pg-tw .sv-t tbody th`, `.pg-tw .sv-t thead th:first-child`, `.pg-lk`, `.pg-note`, `.pg-why`, `@media (pointer:coarse) .pg-lk`
- Project-Agreement (4): `.pg-find`, `.pg-sub`, `.pg-acts`, `.pg-why`
- Project-Closeout (4): `.pg-tw`, `.pg-sub`, `.pg-acts`, `.pg-why`
- Project-Lead (4): `.pg-find`, `.pg-acts`, `.pg-why`, `.pg-out`
- Project-Materials (8): `.pg-find`, `.pg-tw`, `.pg-tw .sv-t th`, `.pg-tw .sv-t td`, `.pg-tw .sv-t tbody th`, `.pg-sub`, `.pg-acts`, `.pg-why`
- Project-Measure (10): `.pg-find`, `.pg-tw`, `.pg-tw .sv-t th`, `.pg-tw .sv-t td`, `.pg-tw .sv-t tbody th`, `.pg-lk`, `.pg-sub`, `.pg-acts`, `.pg-out`, `@media (pointer:coarse) .pg-lk`
- Project-Payments (2): `.pg-rail`, `.pg-acts`
- Project-Production (4): `.pg-find`, `.pg-sub`, `.pg-acts`, `.pg-why`
- Reports (4): `.pg-tw .sv-t th`, `.pg-tw .sv-t td`, `.pg-tw .sv-t tbody th`, `.pg-lk`
- Settings (10): `.pg-hd`, `.pg-count`, `.pg-tw`, `.pg-tw .sv-t th`, `.pg-tw .sv-t td`, `.pg-tw .sv-t tbody th`, `.pg-tw .sv-t thead th:first-child`, `.pg-lk`, `.pg-why`, `@media (pointer:coarse) .pg-lk`
- SignIn (2): `.pg-sub`, `.pg-note`
- Survey2-Crew (4): `.pg-q`, `.pg-chip`, `.pg-sub`, `.pg-acts`
- Survey2-Project (10): `.pg-cols`, `.pg-rail`, `.pg-sec`, `.pg-chips`, `.pg-chip`, `.pg-chip[aria-pressed="true"]`, `.pg-tw`, `.pg-acts`, `.pg-why`, `@media (pointer:coarse) .pg-chip`
- Survey2-Quote (6): `.pg-q`, `.pg-cols`, `.pg-tw`, `.pg-sub`, `.pg-acts`, `.pg-note`
- Tools (6): `.pg-q`, `.pg-count`, `.pg-fb`, `.pg-chips`, `.pg-chip`, `.pg-acts`
