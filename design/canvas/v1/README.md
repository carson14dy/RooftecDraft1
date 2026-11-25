# Pinned design, version 1

This folder is the pinned, read-only copy of the Rooftec design canvas (app plan 1.1 and task A1a). The app's generated screens, the shell, the kit and the reference pictures are made from it. Nothing here is edited by hand: a change to the design makes a new pinned version beside this one.

## What it is

- **Made on 2026-11-25** from the canvas as it stood after the second pass.
- **Without the I1 canvas sweep**, by Carson's decision of 2026-11-25: the design is pinned now, and the open canvas gaps the sweep would have closed are listed in `docs/plan/open-items.md`.
- **28 boards, the shell template and `canvas.json`**, copied as they are, apart from the supplier figures below. **`DESIGN.md`**, the canvas's design tokens (the stage palette, neutrals, surfaces, radii, shadows, type, spacing, breakpoints, touch and focus), is copied byte for byte; it holds no supplier figure. Its breakpoints line (1180, 820 and 600) still differs from the boards' own styles, as "Before A1a can start", item 5, of the app plan notes; it is pinned as the canvas has it, and A2 settles which one the app follows. The design tool's own runtime script, which the boards load to open, is not ours and is not in this folder. It is never committed or shipped.

## Supplier prices are sample figures

Git holds no supplier cost (`CLAUDE.md`; app plan 1.3, rule 2). Every supplier price figure in the pinned files is a sample figure, and so is every figure worked out from one. Real store prices reach the app only through the price import (app plan 1.3, rule 3; task A43).

- **`sample-figures.json`** holds the sample figure for each supplier price field, by key: the Pricebook products, the P-1036 pick list prices and line totals, "Known so far" for both stores, the P-1032 supplier invoice, credit, net and paid, the rows of the Pricebook's import preview (`importPreview`), the Pricebook's prices note and price label (`pricebookNotes`), and the Materials, Measure and Reports figures worked out from them. It holds no real price. A missing price is `null`, shown as unknown, never zero.
- **The lines, units and unknown lines** are the canvas's own. Only digits differ from the canvas, apart from the words below that said where a price came from.
- **The pin step changed only these lines** in each of the 29 html files: the products of `PRICEBOOK`, the P-1036 lines and the "Known so far" line of `PICKLISTS`, the comment above the sample block, which now says the prices are sample figures, and `PRICEBOOK.entered` and `PRICEBOOK.captured`, which named the stores' online listings and a capture date and now hold the sample note and label of `sample-figures.json` (`pricebookNotes`). In `Pricebook.dc.html` and `Project-Measure.dc.html` it also changed one code comment each that called the prices store listings. The words on screen in the pages' own logic and markup that still call a sample price a store listing (the Pricebook's price source label and history, the Materials and Measure price notes, and one Tools notice) are left as the canvas has them; each is a gap line in `docs/plan/open-items.md`. In three files (`Customer-Link.dc.html`, `Document.dc.html` and `Field-Sales.dc.html`) it also changed one code comment: the working folder it gave for the approved drafts now reads their place in the repository, `docs/reference/legal/drafts`, as in the reference copies. In `Pricebook.dc.html` it also changed the file rows of the import preview (`pgImpFile`, in the page's own logic, outside the sample block): each changed row is its product's sample price moved by a stated percent, and the one added row, for a product with no sample price, is an invented sample figure. The P-1032 supplier figures were already the design's sample figures and are unchanged. The step worked each line total and sum out again from the sample prices. The sample block is still byte-identical in all 29 files.
- **Store and product names are neutral** ("West store", "East store", "Architectural shingle"). No pinned file names a store or a brand.
- **Six figures carry a constant ID** and are not supplier prices: PRC-1, PRC-2, LAB-1, LAB-2, LAB-3 and MAT-2. They stay as the design shows them and must equal `docs/spec/constants.md` exactly (app plan 1.3). No other rate, cost or price in the pin equals a value in `constants.md`.

## Files

| File | What it is |
|---|---|
| `_Shell.dc.html` | The shell template: header, left nav card, bottom-left card, right rail, view-as bar, kit, shared sheets and the sample registry |
| `Artboard-brj7.dc.html` | Dashboard (Owner) |
| `Pipeline.dc.html` | Pipeline |
| `Survey2-Project.dc.html` | Project overview |
| `Survey2-Quote.dc.html` | Quote |
| `Survey2-Crew.dc.html` | Crew phone |
| `Project-Lead.dc.html` | Project, Lead tab |
| `Project-Measure.dc.html` | Project, Measure tab |
| `Project-Agreement.dc.html` | Project, Agreement tab |
| `Project-Materials.dc.html` | Project, Materials tab |
| `Project-Production.dc.html` | Project, Production tab |
| `Project-Payments.dc.html` | Project, Payments tab |
| `Project-Closeout.dc.html` | Project, Closeout tab |
| `Document.dc.html` | Customer document |
| `Customer-Link.dc.html` | Customer link page |
| `CustomerDrawer.dc.html` | Customer panel on any page |
| `Field-Sales.dc.html` | Sales phone |
| `Maps.dc.html` | Maps |
| `Canvass.dc.html` | Canvass |
| `Canvass-Phone.dc.html` | Canvass phone |
| `Pricebook.dc.html` | Pricebook |
| `TeamHub.dc.html` | Team Hub |
| `TeamHub-Customers.dc.html` | Team Hub, Customers tab |
| `TeamHub-People.dc.html` | Team Hub, People tab |
| `Tools.dc.html` | Tools |
| `Index.dc.html` | Index |
| `Reports.dc.html` | Reports and exports |
| `Settings.dc.html` | Settings |
| `SignIn.dc.html` | Sign in |
| `canvas.json` | The canvas layout: pages, board places and titles |
| `sample-figures.json` | The sample figures, by key (above) |
| `DESIGN.md` | The design tokens, the canvas's own file, copied byte for byte (app plan 1.1, the tokens row; A2's token test reads it) |
| `README.md` | This file: the pin note |
| `SHA256SUMS` | The SHA-256 of every other file in this folder |

## Checking the hashes

`SHA256SUMS` holds one SHA-256 per file, in the format `sha256sum` reads. From the repository root:

```
cd design/canvas/v1 && sha256sum -c SHA256SUMS
```

Every line must print `OK`. A file that differs means the pinned copy was changed; it is put back from git, or a new version is pinned.
