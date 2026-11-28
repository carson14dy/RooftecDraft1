# Rooftec design system: the Cream theme

Carson DeYoung sent 27 page templates on 2026-11-08 and wrote: "This is my design I want for draft 1. Use the Rooftec one." Each page came in two variants. This file is about the Cream variant, which carries his roof-and-wordmark logo. It replaces the quartzite palette of the 2026-11-06 draft (see "What this replaces" at the end).

The templates are mockups made from example data. Every number, name, date and address in them is template data. None of it is a decision, and none of it comes from constants.md.

Sizes below are in CSS pixels for a 1440 px desktop. The mockups are 1586 px wide, so their pixel sizes were scaled by about 0.9 and rounded onto the 8 px grid.

## 1. Colour tokens

The token names are the ones the app already uses (`app/styles/app.css`, `docs/design/tokens.css`, `tokens.json`; since A2, `app/styles/old/app.css` and `docs/design/cream/`). Only the values change. Components keep working without renaming classes.

### Grounds, lines and text

| Token | Hex | Used for | Checked contrast |
|---|---|---|---|
| `--ground` | `#FFF4E2` | Page background (ivory); the sidebar sits on it with no card | - |
| `--surface` | `#FFFCF6` | Cards, panels, tables, inputs (warm white) | - |
| `--raised` | `#F6EAD4` | Hover on rows and nav items; table header fill when sand is too strong | Text on it 11.5:1 |
| `--border` | `#D9CDBB` | Card edges and the sidebar's right hairline (warm grey). Decoration only, never the only edge of a control | 1.5:1 (not a control) |
| `--rule` | `#EADFCC` | Row rules inside lists and tables | - |
| `--control` | `#857B6C` | Borders of inputs, checkboxes, outlined buttons and radio rings | 3.8:1 on ground, 4.1:1 on surface, 3.3:1 on sand |
| `--text` | `#302D27` | All words and line icons (charcoal); never pure black | 12.6:1 ground, 13.4:1 surface, 10.8:1 sand |
| `--muted` | `#665F53` | Subtitles, helper text, meta, timestamps | 5.8:1 ground, 6.2:1 surface, 5.0:1 sand |

### The accent

The templates use one ochre for buttons, selected labels, links and icons. Ochre is too light to be text: `#C38A29` on ivory is 2.8:1. So the accent splits into a fill colour and a text colour. On screen they read as the same ochre family.

| Token | Hex | Used for | Checked contrast |
|---|---|---|---|
| `--accent` | `#C38A29` | Primary button fill, checked checkbox fill, done stage dots, progress fill, the 4 px left bar on a selected card or row | Charcoal text on it 4.6:1. Never text on a light ground |
| `--on-accent` | `#302D27` | Text and icons on an ochre fill (Carson's prompt: "primary ochre buttons have dark charcoal text") | 4.6:1 |
| `--accent-soft` | `#F1E2C8` | Sand: selected nav pill, selected tile, selected row, icon tiles, neutral chips, info notices | - |
| `--accent-track` | `#E9D7B6` | Progress-bar track, skeleton bars | - |
| `--accent-ink` | `#7A4F10` | Ochre-looking text: links, breadcrumb links, the selected nav label and icon, selected tab label, chip text on sand, outlined-accent button text | 6.5:1 ground, 6.9:1 surface, 5.6:1 sand |
| `--focus` (new) | `#7A4F10` | 2 px focus outline, 2 px offset | 5.4:1 on ground |

### Status

Status is never colour alone. Every state carries a word, and most carry a glyph. The templates keep green, red and caution yellow. The few blue elements left in the Cream PNGs (Queued chip, Saving spinner, Owner-only chip, Stale chip) become neutral or sand.

| Token pair | Fill / ink | Used for |
|---|---|---|
| `--pill-positive-bg` / `-ink` | `#E3F1E6` / `#1F5133` (7.9:1) | Synced, Current price, recorded outcomes. Not for "Signed" or "Sent" (see section 8) |
| `--positive` | `#1F6B3F` | Check glyphs and the success line (5.6:1 on surface) |
| `--pill-negative-bg` / `-ink` | `#FDECEA` / `#8A1C14` (8.1:1) | Failed, Missing, Incomplete, Blocked, "Not ready" |
| `--negative` | `#B42318` | Validation: the field border, the alert glyph and the error line (5.8:1 on the pink fill, 6.0:1 on ground) |
| `--pill-warning-bg` / `-ink` / `-border` | `#FDF0C8` / `#7A4A00` (6.6:1) / `#9A6B00` | Caution strips (a pale yellow fill, amber border and a warning triangle): "Aerial measurements are draft only", "No permit evidence on file", order hold notices |
| `--pill-neutral-bg` / `-ink` | `#EFE6D8` / `#4A443A` (7.8:1) | Not yet, Not started, Queued, Owner only, Stale, Superseded |
| Sand chip | `--accent-soft` / `--accent-ink` (5.6:1) | Review states: Draft, Needs review, Unverified, Unknown, Not entered, Pending |
| Disabled | `--disabled-bg` `#ECE3D4` fill / `--disabled-ink` `#665F53` text (5.0:1) | Disabled buttons. A disabled control always has a stated reason next to it. The templates' `#6F675A` is 4.4:1, so the muted colour is used instead (stage 0, 2026-11-08) |

The template's lilac "Delivery" swatch belongs to the Calendar page, which is not built. It is left out until that page exists.

### Browser chrome

- `<meta name="theme-color">` and the manifest `theme_color` change from `#983e55` to `#FFF4E2`.
- The manifest `background_color` stays at the logo's cream (`#fdead2`), or moves to `#FFF4E2`. Either works with the icons.

### Contrast test

`tests/unit/design-tokens.test.ts` checks every listed pair. The new `tokens.json` must list at least these pairs:
- `text` on `ground`, `surface`, `accent-soft`, `raised`;
- `muted` on `ground`, `surface`, `accent-soft`;
- `accent-ink` on `ground`, `surface`, `accent-soft`;
- `on-accent` on `accent` (4.5);
- `control` on `ground` and `surface` (3.0);
- `focus` on `ground` (3.0);
- each pill ink on its pill fill, and `negative` on the error fill.

Do not add `accent` on `ground` as a text pair. It fails, and that is why `accent-ink` exists.

## 2. Type

### Family

The app ships Plus Jakarta Sans (OFL-1.1) in 400, 500, 600 and 700. The templates use a heavy geometric sans for headings.

**Recommendation: keep Plus Jakarta Sans and add the 800 weight** (`@fontsource/plus-jakarta-sans/latin-800.css`) for the company name and page titles.
- It is geometric and has an 800 weight, so the heavy headings match closely.
- It has tabular figures (`tnum`). Money, times and quantities in columns line up. Draft #1 dropped DM Sans for lacking them.
- It is already bundled, licence-checked and offline-ready. Adding one weight is one file and one line in the licence list (the package is already listed).

### Scale

| Role | Size / weight / line height | Where the templates use it |
|---|---|---|
| Display | 56 px / 800 / 1.05 (phone 36 px) | Sign-in headline "Your workday, organized." only |
| Company name | 32 px / 800 / 1.15 (phone: 18 px / 700 in the top bar) | Header, every office page |
| Page title (h1) | 32 px / 800 / 1.15 (phone 24 px) | "123 Maple Ave", "Manual pricebook", "Project money" |
| Section title (h2, card title) | 22 px / 700 / 1.25 (phone 20 px) | "Project workspace", "Roof history & evidence", "Version history" |
| Big value | 28 px / 800 / 1.15, tabular | Stat and summary cards: "Quote", "Not yet set", "24.0 squares" |
| Row title | 16 px / 600 | Bold names in tables, lists and tiles |
| Body | 16 px / 400 / 1.5 | All body text at every width. The templates' body is larger than draft #1's 14 px desk size |
| Small and labels | 14 px / 500 | Breadcrumb, helper text, chip text, table headers, card labels above big values |
| Floor | 13 px | Nothing smaller anywhere (sunlight) |

- Sentence case everywhere. No all-caps, except the template's "ON HOLD" chip, which becomes "On hold".
- Letter spacing: -0.015em on 800-weight headings; normal elsewhere.
- Every figure uses `font-variant-numeric: tabular-nums` (already in app.css).

## 3. Space, radius, size

| Token | Value | Notes |
|---|---|---|
| `--unit` | 8 px | All spacing is a multiple of 8 (4 allowed inside chips) |
| `--gap` | 24 px (phone 16) | Between cards |
| `--pad` | 32 px (phone 16) | Canvas padding; 16 px side gutter on phones |
| `--card-pad` | 24 px (phone 16) | Inside cards |
| `--radius-card` | 12 px | Cards, panels, tiles. The auth card uses 16 px |
| `--radius-control` | 10 px | Buttons, inputs, selects, nav pills |
| `--radius-chip` (new) | 8 px | Chips and badges; avatars and stage dots are round |
| `--touch` | 48 px | Every control, nav row, tab and link target, 48 x 48 or larger. Template buttons are about 46 px; the app keeps 48 |
| Shadow | none | Cards are flat: fill plus a 1 px `--border` edge |
| Icon tile | 48 px square on cards (40 px in list rows), radius 10 px, `--accent-soft` fill, 24 px line icon in `--accent-ink` | Stat cards, workspace tiles, action cards, list rows, state panels |
| Line icons | 24 px (20 px in buttons and chips), 1.75 px stroke, round caps and joins, `currentColor` | One consistent set. Draw them as inline SVG in an `Icon` component (permissive licence: hand-drawn in the repo, or a permissively licensed set such as Lucide under ISC, added to the licence list) |

## 4. The shell

### Office shell (Owner/Admin and Estimator)

Layout at 1440 px: sidebar 256 px plus the main column. The sidebar sits on the ivory ground with a 1 px `--border` right edge.

- **Top of the sidebar:** Carson's house-and-wordmark logo (`/brand/rooftec-logo.png`, 44 px tall) at the left. A 40 px outlined square collapse button with a left chevron sits at the right of the logo. The button's hit area is padded to 48 px.
- **Nav items:** 48 px tall rows, radius 10 px, a 24 px line icon and a 16 px label. Unselected items are charcoal. The selected item has a sand fill with `--accent-ink` icon and a bold label, and `aria-current="page"`. Hover uses `--raised`.
- **The nine items, in this order:**

  | # | Label | Icon | Selected on |
  |---|---|---|---|
  | 1 | Dashboard | house | `/` |
  | 2 | Pipeline | kanban board (three columns) | the Pipeline list and every project page (`/projects/...`) |
  | 3 | Maps | folded map | `/map`, `/properties/:id` |
  | 4 | Calendar | calendar grid | `/calendar` |
  | 5 | Planner | clipboard with a check | `/planner` |
  | 6 | Aerial Imagery | drone (four rotors) | `/aerial` |
  | 7 | Documents | stacked documents | `/documents` |
  | 8 | Productivity | three rising bars | `/productivity` |
  | 9 | Settings | gear | `/settings`, `/pricebook` |

  Which items are live after the restyle is in `template-route-map.md`. Items that are not built show as "Planned" (section 4.3).
- **Bottom of the sidebar** (page 20): a divider, then Account and Sign out. Owner/Admin's "Export records and photos" stays here, under Account, until Settings has a Backup and export screen. The backup notice (T9) stays in the sidebar above the divider.
- **Collapsed sidebar** (page 26): a 72 px icon-only rail. The logo shrinks to the house mark, and the button's chevron points right. Every icon keeps an accessible name. The button carries a visible charcoal tooltip, "Show navigation", on focus and hover, but the name is also its `aria-label`, so nothing depends on hover. The collapsed state is kept per browser in `localStorage`, wrapped in try/catch. This is a small addition the plan does not name.
- **Header row** (top of the main column, no band):
  - left: the company name from `GET /api/company`, 32 px / 800. It is never typed into the code. The templates say "DeYoung Contracting"; the company record decides;
  - right: the avatar chip (initials of the signed-in user in a 40 px sand circle, with a down chevron) that opens the account menu, and the ochre "+ Project" primary button;
  - the templates draw a bell with an ochre dot. Rooftec has no notification feature in the plan, so **the bell is left out**;
  - the Pricebook page drops "+ Project" (page 18); every other office page keeps it.
- **Page head** under the header: a breadcrumb (14 px; `--accent-ink` links with "/" separators; the current page in charcoal), then the h1, then an optional muted subline joined by middle dots ("P-1039 · Roof replacement"). The page's main action sits on the right of the title block. Property pages may show a 48 px sand icon tile with a house or pin icon beside the address.
- **Phone (under 860 px):** the sidebar folds away. A top bar shows the menu button (48 px), the house logo (32 px) and the company name (18 px / 700). The menu opens the sidebar as a sheet. "+ Project" moves into the sheet's top. No horizontal page scroll at 320 px or wider.

### Crew shell (page 19)

- The same 256 px rail with four items: Assigned jobs, Photos, Sync status, Sign out.
- The header shows the company name and a sand "Crew view" pill with a people icon. No bell, no money and no "+ Project".
- **On a phone** (the crew's real device), the rail becomes the existing crew bar (logo, online state, Sign out). The job list and the job panel stack in one column. The crew page stays phone-first.
- Photos and Sync status are sections of the one crew page today. In the rail they link to those sections (`#sync`, `#kept`) until they are pages of their own.

### Standalone pages (pages 21 to 23)

- Sign-in, set-password and the customer link page `/l` have no sidebar, bell, avatar or nav.
- The logo sits top-left, with the company name beside or under it where the company is known.

### 4.3 "Planned" nav items

- A planned item is drawn in `--muted` with a small neutral "Planned" chip after the label.
- It is a link to one shared page, `/planned/<item>`. That page is inside the shell and shows:
  - the item's name as h1;
  - one line on what it will hold;
  - the task that backs it, or "Not in the plan: Carson decides";
  - a link back.
- It never shows mock data, an empty table or a control that looks usable.
- It is not `aria-disabled` (a disabled link cannot be reached by keyboard). It is an honest page.

## 5. Components

| Component | Spec | Seen on |
|---|---|---|
| **Card** | `--surface`, 1px `--border`, 12 px radius, 24 px padding, h2 22 px / 700 at top, optional actions top-right | Every page |
| **Selected card / row** | `--accent-soft` fill plus a 4 px `--accent` left bar; `aria-current` or `aria-selected` | 2, 3, 8, 18, 19 |
| **Stat card** | 48 px icon tile at left, 14 px muted label above a 28 px / 800 value. Three across at desktop, one column on phones. A value that is not known reads "unknown" plus its constant ID or reason, at the same size | 1, 2, 9, 10, 17, 24 |
| **Icon tile** | Section 3. A green or red tile is allowed only next to a word that says the same thing (page 9) | All |
| **Nav tile** (workspace tile) | Card-like row link: 40 px icon tile, bold title, muted one-line subtext, right chevron. Whole tile is the 48 px+ target. Three across, then two, then one | 10, 25 |
| **Selection tile** | Radio or toggle tile, three across: sand fill and a 2 px `--accent` border plus a filled radio when selected; `--surface` with `--control` border when not. Built on a real `<input type="radio">` | 11, 12, 15, 20, 27 |
| **Table** | Header row on `--raised` (or sand) with 14 px / 600 labels; 56 px rows split by `--rule`; bold first column; numbers right-aligned and tabular. On phones the table scrolls inside its own wrapper, never the page | 8, 12, 13, 17, 18 |
| **Tabs** | Segmented row of 48 px tabs. Selected: sand fill, `--accent-ink` label, 2 px `--accent-ink` underline. Unselected: surface with `--control` outline, or plain text for page tabs. Scroll inside their own row on phones | 2, 4, 11, 13, 17, 24 |
| **Project tab bar** | Overview, Measurements, Quote, Agreement (live today); Inspection, Materials, Money, Closeout added when their screens exist. Plain labels, never empty tabs | 17, 24 (extended) |
| **Chip / badge** | 8 px radius, 14 px / 600, 4 x 8 padding, optional 16 px leading glyph. Colours from section 1 | All |
| **Stage tracker** | Eight steps on one line joined by a 2 px line. Done: ochre filled circle with a charcoal check. Current: a 3 px `--accent-ink` ring with a dot, bold label, and the word "current" for screen readers. Not started: a `--control` ring. The line is ochre up to the current step. Labels come from `stage_definition` (company data), never from code. The heading reads "Workflow" with "stage names proposed" while data-model open item 1 is open. On phones it becomes a vertical list. Each step shows its own stored state, because the eight statuses are independent (CG1, invariant 10): a later step can be done while an earlier one is not | 10, 25 |
| **Progress bar** | 8 px `--accent` fill on an `--accent-track` track, with the count as a chip beside it | 9 |
| **Timeline** | 12 px ochre dots on a 2 px `--border` line. Each event shows a date ("Date unknown" when it has none), a title, a muted source line and a text link | 4, 16 |
| **Notice: info** | Sand fill, circle-i glyph, 16 px text, 12 px radius | 3, 4, 10, 12, 15, 17, 19, 26 |
| **Notice: caution** | `--pill-warning-bg` fill, `--pill-warning-border` 1 px edge, warning-triangle glyph | 4, 7, 12, 27 |
| **Notice: hard block** | A red-tint pill with a triangle: "Not ready: valley measurement missing" | 12 |
| **Button: primary** | `--accent` fill, `--on-accent` 600 label, optional 20 px leading icon, 48 px tall, 10 px radius. One per area | All |
| **Button: secondary** | `--surface` fill, 1 px `--control` border, charcoal label (or `--accent-ink` label for "Open contractor guide" style links) | All |
| **Button: disabled** | Disabled fill and text (section 1), `aria-disabled="true"`, and a visible reason beside it ("Resolve agreement hold first") | 12, 14, 15, 16, 24, 27 |
| **Text link** | `--accent-ink`, 600, with a trailing arrow for "Open ..." links; underlined inline. 48 px target height | All |
| **Icon button** | 40 px outlined square inside a 48 px target, `aria-label` required | 1, 5 |
| **Form field** | 14 px / 600 label above, muted helper line, then the input: `--surface`, 1 px `--control` border, 10 px radius, 48 px tall. Empty by default; placeholders are hints, never values. "Not completed" shows as muted italic in a disabled-fill box | 18, 20, 22, 27 |
| **Field error** (page 26) | 2 px `--negative` border, `#FDECEA` fill, an alert glyph and a red line under the field that says how to fix it ("Enter a measured value or mark Unknown"), tied with `aria-describedby`. "Unknown" is always a valid choice for a measured value | 26 |
| **Checkbox** | 24 px rounded square, `--control` border; checked is an `--accent` fill with a charcoal check | 11, 13, 24 |
| **Toggle** | Ochre track when on, `--control` track when off, with the state in words | 11 |
| **Avatar / initials** | Round, sand fill, charcoal 14 px / 700 initials. Display only: audit records store the user id | 1, 2, 11, 24 |

### State panels (page 26)

One `StatePanel` component: a 48 px icon tile and a title at the top-left, a large muted icon or skeleton rows, one message line, and at most two actions.

| State | Message and actions | Where it is used now |
|---|---|---|
| First use | "No projects yet" + "+ Project" | Pipeline list, property with no projects |
| Loading | "Loading your records..." with three skeleton rows (`--accent-track`). `aria-busy` on the region | Shell loading, every page fetch |
| Source unavailable | "Map preview unavailable" + Retry + "Use property list" | `/map` when tiles or the geocoder fail (T6) |
| Offline | "3 photos queued on this device" + "Retry when online". It never says sent | Crew page (T8) |
| Permission | "This view is for owners" + a back link that follows the role: Crew to `/crew`, Estimator to `/map` | Any Owner-only screen |
| Fix one field | The field error above, with "Save draft" kept available | Measurements entry |

The info line under the sheet is a standing rule: "Keep drafts during retry. Never replace unknown values with zero."

## 6. Page patterns

- **Office page:** header, breadcrumb, title block, then a 12-column grid. The common split is two thirds plus one third (main plus a right rail of checklists and status).
- **Project pages:** breadcrumb "Pipeline / P-xxxx", the address as h1, then the project tab bar.
- **Phones:** every grid becomes one column in reading order: title, the main answer, then the rail.

## 7. The footer line

Every template ends with "Design template · Example data · Proposed layout". **It is a template device and does not ship.** The app has no footer on office pages. Words that belong to the page stay on the page, never in a footer:
- page 3's "A map pin is not a verified building match.";
- page 14's "Template review only. Not legal advice or completed signing.", which in the app becomes the existing "pending counsel" label.

"Example" and "Illustrative example" chips do not appear on live data either. A live value is real, or it is unknown.

## 8. Rules the templates encode, and how the app keeps them

1. **Unknown is not zero** (invariant 6). Unknown shows as a word: Unknown, Unset, Not entered, Not recorded, Not yet set. Each unknown also names its constant ID or its reason, which the templates leave out. Examples:
   - "Unknown (LAB-4)" for labor above 7/12;
   - "Unset (CLK-6)" for mail grace;
   - "Unknown: no permit evidence" for roof age.

   A "$0" appears only as a computed zero from known inputs.
2. **Only measured values reach the customer** (R8, invariant 3). Draft and aerial values carry a "Draft, internal" chip and the caution strip "Draft aerial values are internal only. Verify before pricing."
3. **Holds:**
   - the order hold reads "On hold" with a lock tile;
   - release stays disabled with its reason;
   - the deadline reads unknown while CLK-3/CLK-4/CLK-6 inputs are unset.
4. **Pending counsel.** Agreement and certificate wording that counsel has not approved carries "pending counsel". The customer page keeps "Simulated signing · Not legal e-sign".
5. **Words for what is recorded, not what is assumed:**
   - "Link made" or "Delivery recorded", never "Sent" meaning received;
   - "Executed" only with signature evidence, never from moving a card;
   - "Approved by Owner/Admin", never the ambiguous "Reviewed".
6. **Completion is not payment.** Physical work, Paperwork and Balance are three separate statuses ("Paid status is tracked separately").
7. **Crew sees no money:**
   - the Crew shell has no price, cost, balance or change-order figure;
   - Estimators see internal costs only with the D8 grant;
   - the Pricebook shows state words, not prices, to an Estimator without the grant.
8. **No public-data owner names or contacts** on property pages.
9. **Tentative is not confirmed.** Confirmation needs evidence, not a click.

## What this replaces

- Draft #1 of 2026-11-06 is superseded by this theme: the Sioux quartzite accent `#983e55` on a cool `#f9fafb` ground. Its README, mocks and screenshots stay in `docs/design/` as the record of that draft and are marked superseded.
- Kept from it:
  - Plus Jakarta Sans;
  - the 8 px unit and 48 px targets;
  - the 13 px floor;
  - "never colour alone";
  - the paperwork clock and the readiness strip as ideas for the Agreement and Overview pages.
