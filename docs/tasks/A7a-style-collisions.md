# A7a style-collision report

Written by `node tools/port/style-collisions.mjs` from the generated sheets (do not edit; `tests/unit/style-collisions.test.ts` fails when it is stale). The design files reuse class names with different rules, so each page's style block is its own sheet, `app/styles/pages/<File>.css`, loaded only on that page and after the shared sheets (`tokens.css`, `shell.css`, `kit.css`), in the order the design file has them (plan 1.1). The sample build loads exactly one page sheet per document (`app/sample/screen.tsx`), so the collisions below draw each page as its design file does; the pixel gate holds that.

| Page | Selectors in its sheet | Shared selectors it restyles | Shared selectors it repeats unchanged | Shared classes it restyles in its own rules | Other page sheets that give one of its selectors a different rule |
|---|---:|---:|---:|---:|---|
| Artboard-brj7 | 303 | 0 | 0 | 13 | Canvass 3, Canvass-Phone 3, Customer-Link 1, CustomerDrawer 1, Field-Sales 2, Index 3, Maps 3, Pipeline 12, Pricebook 1, Project-Agreement 3, Project-Closeout 2, Project-Measure 1, Reports 1, Settings 1, SignIn 1, Survey2-Crew 1, Survey2-Project 2, Survey2-Quote 1, TeamHub 1, TeamHub-Customers 1, TeamHub-People 1, Tools 4 |
| Reports | 71 | 0 | 0 | 5 | Artboard-brj7 1, Canvass 2, Canvass-Phone 2, Field-Sales 4, Index 4, Maps 2, Pipeline 2, Pricebook 7, Project-Agreement 3, Project-Closeout 2, Project-Lead 1, Project-Materials 6, Project-Measure 9, Project-Production 1, Settings 6, SignIn 1, Survey2-Crew 3, Survey2-Project 3, Survey2-Quote 3, Tools 3 |
| Settings | 111 | 0 | 0 | 4 | Artboard-brj7 1, Canvass 1, Canvass-Phone 4, Document 1, Field-Sales 3, Index 10, Maps 3, Pipeline 4, Pricebook 10, Project-Agreement 4, Project-Closeout 4, Project-Lead 4, Project-Materials 11, Project-Measure 9, Project-Payments 2, Project-Production 3, Reports 6, SignIn 1, Survey2-Crew 3, Survey2-Project 5, Survey2-Quote 5, Tools 2 |

What follows from it:

- **A page sheet that restyles a shared selector or class** changes that piece on its own page only, as the design file does there; the pixel gate holds it on each page. A shared piece is never restyled for every page from a page sheet.
- **Two page sheets with a different rule for one selector** must never be in one document. The sample build loads one page sheet per document and loads a new document to move to another page. No production route draws these pages yet (A7a changes no production address); the task that puts a page live loads its sheet on that route only, so a move between two office pages drops the last page's sheet.

## Artboard-brj7

No selector of its sheet is a selector of a shared sheet: every rule is the page's own.

Shared classes its own rules style (the rule's last compound names the class; rules per class): `.is-done` 1 (shell.css), `.is-sel` 1 (kit.css), `.kit-chip` 3 (kit.css), `.kit-mapk` 1 (kit.css), `.kit-mark` 4 (kit.css), `.kit-mbox` 3 (kit.css), `.kit-mleg` 1 (kit.css), `.kit-mstat` 1 (kit.css), `.sv-bd` 2 (shell.css), `.sv-h2` 1 (shell.css), `.sv-hdr` 2 (shell.css), `.sv-num` 3 (shell.css), `.sv-pb` 1 (shell.css).

Selectors another page sheet gives a different rule, by sheet (49 pairs):

- Canvass (3): `.pg-rl`, `.pg-empty`, `.pg-foot`
- Canvass-Phone (3): `.pg-rx`, `.pg-st`, `.pg-hint`
- Customer-Link (1): `.pg-foot`
- CustomerDrawer (1): `.sv-seg`
- Field-Sales (2): `.pg-st`, `.pg-hint`
- Index (3): `.pg-sort`, `@media (hover:hover) and (pointer:fine) .pg-sort:hover`, `@media (pointer:coarse) .pg-sort`
- Maps (3): `.pg-kind`, `.pg-empty`, `.pg-foot`
- Pipeline (12): `.sv-tx`, `.sv-unf`, `.sv-p5`, `.sv-p5 li`, `.sv-p5 li::after`, `a.sv-p5i`, `.sv-p5 li+li:not(.sv-p5x) a.sv-p5i::before`, `.pg-lnk`, `@media (pointer:coarse) .pg-lnk`, `.pg-ra`, `.pg-rx`, `.pg-st`
- Pricebook (1): `.pg-ra`
- Project-Agreement (3): `.pg-legend`, `.pg-rl`, `.pg-st`
- Project-Closeout (2): `.pg-ra`, `@media (pointer:coarse) .pg-ra`
- Project-Measure (1): `.pg-empty`
- Reports (1): `.pg-mine`
- Settings (1): `.pg-rl`
- SignIn (1): `.pg-go`
- Survey2-Crew (1): `.pg-hint`
- Survey2-Project (2): `.pg-legend`, `.pg-rl`
- Survey2-Quote (1): `.pg-legend`
- TeamHub (1): `.sv-seg`
- TeamHub-Customers (1): `.sv-seg`
- TeamHub-People (1): `.sv-seg`
- Tools (4): `.pg-sw`, `.pg-mrow`, `.pg-st`, `.pg-foot`

## Reports

No selector of its sheet is a selector of a shared sheet: every rule is the page's own.

Shared classes its own rules style (the rule's last compound names the class; rules per class): `.is-free` 1 (shell.css), `.is-unk` 1 (kit.css), `.sh-link` 1 (shell.css), `.sh-tab` 1 (shell.css), `.sv-num` 2 (shell.css).

Selectors another page sheet gives a different rule, by sheet (65 pairs):

- Artboard-brj7 (1): `.pg-mine`
- Canvass (2): `.pg-sec`, `.pg-seg`
- Canvass-Phone (2): `.pg-sec`, `.pg-tag`
- Field-Sales (4): `.pg-tabs`, `.pg-sub`, `.pg-tag`, `.pg-seg`
- Index (4): `.pg-tw .sv-t th`, `.pg-tw .sv-t td`, `.pg-tw .sv-t tbody th`, `.pg-lk`
- Maps (2): `.pg-tabs`, `.pg-tag`
- Pipeline (2): `.pg-tw`, `.pg-seg`
- Pricebook (7): `.pg-tw .sv-t th`, `.pg-tw .sv-t td`, `.pg-tw .sv-t tbody th`, `.pg-tw .sv-t thead th:first-child`, `.pg-lk`, `.pg-cap`, `@media (pointer:coarse) .pg-lk`
- Project-Agreement (3): `.pg-sub`, `.pg-tag`, `.pg-cap`
- Project-Closeout (2): `.pg-tw`, `.pg-sub`
- Project-Lead (1): `.pg-log`
- Project-Materials (6): `.pg-tabs`, `.pg-tw`, `.pg-tw .sv-t th`, `.pg-tw .sv-t td`, `.pg-tw .sv-t tbody th`, `.pg-sub`
- Project-Measure (9): `.pg-tw`, `.pg-tw .sv-t th`, `.pg-tw .sv-t td`, `.pg-tw .sv-t tbody th`, `.pg-sub`, `.pg-lk`, `.pg-ev`, `.pg-seg`, `@media (pointer:coarse) .pg-lk`
- Project-Production (1): `.pg-sub`
- Settings (6): `.pg-hd`, `.pg-tw`, `.pg-tw .sv-t tbody th`, `.pg-tw .sv-t thead th:first-child`, `.pg-drv .sh-link`, `@media (pointer:coarse) .pg-lk`
- SignIn (1): `.pg-sub`
- Survey2-Crew (3): `.pg-tabs`, `.pg-sub`, `.pg-seg`
- Survey2-Project (3): `.pg-sec`, `.pg-tw`, `.pg-tag`
- Survey2-Quote (3): `.pg-tw`, `.pg-sub`, `.pg-fig`
- Tools (3): `.pg-tabs`, `.pg-ev`, `.pg-seg`

## Settings

No selector of its sheet is a selector of a shared sheet: every rule is the page's own.

Shared classes its own rules style (the rule's last compound names the class; rules per class): `.kit-h3` 1 (kit.css), `.kit-row` 1 (kit.css), `.rt-sw` 9 (shell.css), `.sh-link` 4 (shell.css).

Selectors another page sheet gives a different rule, by sheet (96 pairs):

- Artboard-brj7 (1): `.pg-rl`
- Canvass (1): `.pg-rl`
- Canvass-Phone (4): `.pg-count`, `.pg-tag`, `.pg-hist`, `.pg-why`
- Document (1): `.pg-why`
- Field-Sales (3): `.pg-sub`, `.pg-tag`, `.pg-warn`
- Index (10): `.pg-hd`, `.pg-count`, `.pg-tw`, `.pg-tw .sv-t th`, `.pg-tw .sv-t td`, `.pg-tw .sv-t tbody th`, `.pg-tw .sv-t thead th:first-child`, `.pg-lk`, `@media (pointer:coarse) .pg-lk`, `.pg-why`
- Maps (3): `.pg-tag`, `.pg-warn`, `.pg-why`
- Pipeline (4): `.pg-tw`, `.pg-rows`, `.pg-blk`, `.pg-why`
- Pricebook (10): `.pg-hd`, `.pg-tw`, `.pg-tw .sv-t th`, `.pg-tw .sv-t td`, `.pg-tw .sv-t tbody th`, `.pg-lk`, `.pg-rv`, `@media (pointer:coarse) .pg-lk`, `.pg-nw`, `.pg-why`
- Project-Agreement (4): `.pg-sub`, `.pg-rl`, `.pg-tag`, `.pg-why`
- Project-Closeout (4): `.pg-tw`, `.pg-sub`, `.pg-hist`, `.pg-why`
- Project-Lead (4): `.pg-nb`, `.pg-dl`, `@media (pointer:coarse) .pg-nb`, `.pg-why`
- Project-Materials (11): `.pg-dl`, `.pg-tw`, `.pg-tw .sv-t th`, `.pg-tw .sv-t td`, `.pg-tw .sv-t tbody th`, `.pg-sub`, `.pg-blk`, `.pg-warn`, `.pg-hist`, `.pg-nw`, `.pg-why`
- Project-Measure (9): `.pg-tw`, `.pg-tw .sv-t th`, `.pg-tw .sv-t td`, `.pg-tw .sv-t tbody th`, `.pg-sub`, `.pg-lk`, `@media (pointer:coarse) .pg-lk`, `.pg-wg`, `.pg-wl`
- Project-Payments (2): `.pg-dl`, `.pg-code`
- Project-Production (3): `.pg-sub`, `.pg-hist`, `.pg-why`
- Reports (6): `.pg-hd`, `.pg-tw`, `.pg-tw .sv-t tbody th`, `.pg-tw .sv-t thead th:first-child`, `.pg-drv .sh-link`, `@media (pointer:coarse) .pg-lk`
- SignIn (1): `.pg-sub`
- Survey2-Crew (3): `.pg-dl`, `.pg-sub`, `.pg-warn`
- Survey2-Project (5): `.pg-dl`, `.pg-tw`, `.pg-rl`, `.pg-tag`, `.pg-why`
- Survey2-Quote (5): `.pg-tw`, `.pg-sub`, `.pg-blk`, `.pg-warn`, `.pg-hist`
- Tools (2): `.pg-count`, `.pg-dl`
