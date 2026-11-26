# Design

## The pinned design and its tokens (A2, 2026-11-26)

The design the app is now built to is pinned in [`design/canvas/v1/`](../../design/canvas/v1/README.md) (2026-11-25; Carson: "Pin now, build app"), and the app plan's tasks replace the old screens with it one by one. Its tokens are recorded here:

| Path | What it is |
|---|---|
| [tokens.json](tokens.json) | The pinned design's tokens: the 41 colours of its token block and `--warn` from its `DESIGN.md`, the stage colours' Display P3 values, the two IBM Plex families and their weights, the type roles, radii, spacing and shadows (each with the design rule that carries it), the breakpoints the design files' styles use, and the contrast pairs. `tests/unit/design-tokens.test.ts` checks every value against `DESIGN.md`, the 29 design files and the app's sheets |
| [cream/](cream/) | Design draft 1 (Cream)'s `tokens.css` and `tokens.json`, below. They dress the old screens only, which keep them under the old-screens layout until each is replaced; `tests/unit/design-tokens-cream.test.ts` keeps their contrast checks |

In the app, `npm run port` writes the base sheets from the pin, text for text: `app/styles/tokens.css` (the token block), `shell.css` (the rest of the shell's styles) and `kit.css` (the kit, the project frame, the shared sheets, the paper and the map), which, loaded in that order, are the design files' shared style text exactly; `app/styles/tokens-added.css` (`--warn`, which `DESIGN.md` lists and no pinned token block declares; the real app only); and `app/ui/StageSprite.tsx` (the 26 stage badge symbols of the shell's symbol block). `app/styles/fonts.css` bundles IBM Plex Sans 400 to 700 and IBM Plex Mono 400 to 600 from `@fontsource`; no page asks an outside font host. The root loads the fonts and the tokens; the shell and kit sheets set element-wide rules, so they load with the new layouts (A4).

Two faults of the pin are settled for the app here, without editing the design: `--warn` (above), and the breakpoints, where `DESIGN.md` lists 1180, 820 and 600 and the design files' styles use those and 359, 480, 601, 640/641, 820/821, 840, 1000 and 1280. The styles are the source (plan 1.1); `tokens.json` lists both, and the token test holds the app's sheets to the styles.

---

## Design draft 1 (Cream), from Carson's templates of 2026-11-08 (the old screens)

Carson drew 27 pages for Rooftec and chose the Cream variant on 2026-11-08 ("This is my design I want for draft 1. Use the Rooftec one."). The app is restyled to them; the task record is [docs/tasks/design-cream.md](../tasks/design-cream.md). The quartzite draft of 2026-11-06 is superseded; its text is kept at the end of this file and its files stay as the record.

## What is here

| Path | What it is |
|---|---|
| [design-system.md](design-system.md) | The look: tokens, type, components, the states, and the words that never reach the app |
| [template-route-map.md](template-route-map.md) | What happens to each of the 27 pages and the sidebar: built, restyled, Planned or left out, and why; the inventory of the originals with their SHA-256 |
| [templates/cream/](templates/cream/) | Carson's 27 Cream pages as reduced JPEG copies (1200 px wide), with their original numbering. The full-size PNGs and the Blue set stay out of the repository; their names and hashes are in the route map |
| [cream/tokens.css](cream/tokens.css), [cream/tokens.json](cream/tokens.json) | The Cream tokens (moved to `cream/` by A2): colour roles, type, spacing, radii and the 48 px targets. `tests/unit/design-tokens-cream.test.ts` checks every text-on-background pair the system names (4.5:1, or 3:1 for large text) and that the two files agree. `app/styles/old/tokens.css` mirrors them |
| [screens/cream/](screens/cream/) | Screenshots of the restyled screens at 390 and 1440 px, one state per screen, reduced to JPEG (one representative state per screen, viewport-sized at 1440 × 900 and 390 × 844 (320 × 568 for the crew job), JPEG quality 78, 38 files and 2.4 MB in all; the full set of 210 captures stays in the session) |
| [logo/carson/](logo/carson/) | Carson's logo (supplied 2026-11-06): the full version with mountains and the house-only version. The app uses the house-and-wordmark version everywhere |
| [mock/](mock/), [screens/](screens/)`*.png`, [logo/](logo/)`*.svg` | The quartzite draft's mocks, first screens and mark, kept as the record; the mock has its own copy of the old tokens so it still renders |

## The decisions in short

The sixteen decisions are in the task record with their reasons; the ones a reader of the screens notices first:

- **The ochre is split** for contrast: fills and marks are Carson's `#C38A29` with charcoal text on them; links, the selected navigation label and chip text are the darker `#7A4F10`, because the templates' ochre text on ivory is 2.6:1 and the rule is 4.5:1.
- **Plus Jakarta Sans** stays, with the 800 weight added for the company name and page titles.
- **Nine sidebar items**, as the templates show; the six not yet built (Dashboard, Calendar, Planner, Aerial Imagery, Documents, Productivity) are muted with a "Planned" chip and lead to a page that names their task. Pricebook sits under Settings; "Crew view" left the office navigation and is reachable from Settings and the project's crew panel.
- **Four small office screens** came with the templates, each from reads and writes that already existed: the Pipeline list (the office home), the Project overview hub with a tab bar on every project page, the Settings hub and New project. No board, counts, drafts or new fields.
- **The house-and-wordmark logo** everywhere; no bell; the company name only from the company record; no "Forgot password?" flow.
- **Nothing behind the screens changed:** every route, read and write; the rule strings (unknown stays unknown with its constant ID, "pending counsel", the delivery words, Crew sees no money, the Estimator's costs only with the grant); the session check, the Crew redirect, the backup notice, the export flow, the crew service worker and the offline queue.

## Tokens

The values are in [cream/tokens.json](cream/tokens.json); the contrast pairs the test checks are listed there under `colorNotes`. In short: ground `#FFF4E2`, cards `#FFFCF6`, text `#302D27`, accent `#C38A29` (fills) and `#7A4F10` (text), selection `#F1E2C8`, borders `#D9CDBB`, focus a 2 px outline in `#7A4F10`; body text 16 px; radii 12 px for cards, 10 px for controls, 8 px for chips; a 256 px sidebar and a 72 px rail; every control 48 × 48 px or larger.

## Checks

`design-tokens-cream.test.ts` (contrast; `design-tokens.test.ts` until A2), `design-leftovers.test.ts` (none of the templates' example words, badges or colours reach `app/`), `tests/e2e/design-cream-shell.spec.ts` and one `design-cream-<stage>.spec.ts` per page stage (no sideways scroll at 320, 390 and 1440; 48 px controls; the navigation state per route; the focus outline; the rule strings on each screen), beside the whole existing suite. The record lists the runs and their results.

## Open items

Listed in the task record for Carson: the darker ochre for text, the Planned items shown, the house logo on sign-in, the words kept because specs pin them ("Approved", "Take photo", the price pill), the manifest text, the consent card's place on the customer page, and the duplicated head buttons on project pages.

---

## Superseded 2026-11-08: the quartzite draft (2026-11-06)

The text below is the README as it stood before the Cream restyle, kept as the record of draft #1's first direction. Its files are listed above.

Drafted by Claude on 2026-11-06. Carson asked for it after session 2 and will change it later.
- **Replaces:** the earlier approved mock and the ivory, sepia and terracotta direction (b1-slice.md, Design).
- **Needed by:** T6.

### What is here

| Path | What it is |
|---|---|
| [tokens.css](cream/tokens.css), [tokens.json](cream/tokens.json) | Colour roles, type, an 8 px spacing unit, radii and 48 px touch targets. `tests/unit/design-tokens.test.ts` checks every listed colour pair for contrast and that the two files agree |
| [logo/carson/](logo/carson/) | **Carson's logo, the one the app uses** (supplied 2026-11-06): the full version with mountains and the house-only version, pixels as he sent them, metadata removed |
| [logo/](logo/) | Draft #1's mark and wordmark (SVG), kept for the record; the app no longer uses them |
| [mock/](mock/) | Five clickable mock screens built from one synthetic dataset (`mock/data.js`) |
| [screens/](screens/) | The first screen of each mock at 1440 × 900 and 390 × 844 |

To open the mocks, serve this folder and visit `http://localhost:8765/mock/`. Browsers block the fonts when the files are opened directly from disk.

```bash
python3 -m http.server 8765 --directory docs/design
```

### Decisions in this draft

- **Style.** The "accent ladder" style from the design skill (app sheet seed 717564358, kind smb-admin, light):
  - one hue at full strength on small marks only;
  - its pale tints on areas;
  - a labelled sidebar on the page ground;
  - flat white panels with quiet 1 px edges.
- **Why that style.** Rooftec is mostly status: stages, clocks, readiness and photo sync. One hue on small marks plus tints keeps that status readable on a phone in sunlight. Colour stays on data, status and the one main button.
- **The hue: Sioux quartzite.** The city's pink stone, as a rose of `#983e55` (hue 345) with tints `#fbf1f4` and `#f0d6dd` and ink `#581d2c`.
  - Contrast: 6.7:1 on white.
  - It is not terracotta, cream, violet or indigo; the design inspector checks all four.
  - The ground stays a cool `#f9fafb` for contrast outdoors.
- **Signature element: the paperwork clock** on the Project overview, drawn to the minute from the agreement's `executed_at`:
  - the SD 72-hour window (CLK-3);
  - the FTC three-business-day window, Saturday counted and Sunday and holidays skipped (CLK-4, CLK-5);
  - the order and dispatch hold (CLK-7).
  - Mail grace (CLK-6) is unset, so the hold's end is drawn as an open dashed bar and the release time reads "unknown" (invariant 6).
  - The clock is labelled with the rules-pack version and "pending counsel" (T13).
- **The readiness strip** sits under it: the six "Ready to install" lines, each with who and when, and the sign-off disabled with its reason.
- **Typeface: Plus Jakarta Sans** (SIL Open Font License 1.1), in 400, 500, 600 and 700.
  - The skill dealt DM Sans, but DM Sans has no tabular figures: it has no `tnum` feature, and its digits run 312 to 684 units wide, so money and times in columns cannot line up.
  - Plus Jakarta Sans keeps DM Sans's geometric feel and has `tnum`; every figure on screen uses it.
  - The font files and their licence are in [mock/fonts/](mock/fonts/). T6 adds the font through npm, where the licence check (W9) accepts OFL-1.1.
- **Logo: Carson's own, since 2026-11-06.** Charcoal brush lettering, a house roof with an amber gable, and in the full version a mountain line.
  - `scripts/brand-assets.py` makes the app's files in `public/brand/` from the originals in [logo/carson/](logo/carson/): each logo cut from its paper so it sits on any ground, a dark version of each, and the app icons and favicons from the house mark on the logo's cream.
  - Where it shows: the full logo on sign-in, set-password and the home page; the house logo in the sidebar, the phone top bar and the crew bar.
  - Draft #1's mark (a gable at exactly 7/12, the pitch where the labor rate steps up, with a pitch triangle and a Plus Jakarta Sans wordmark) stays in logo/ for the record.
  - **Open:** the palette below was chosen before the logo. Its quartzite accent does not match the logo's charcoal and amber on cream; Carson decides whether it changes.
- **Changes from the dealt style, for the field:**

  | Item | Dealt style | This draft |
  |---|---|---|
  | Controls, nav rows, tabs and links | 32 px | 48 × 48 px or larger (b1-slice.md) |
  | Spacing | — | Multiples of 8 px |
  | Body text | 14 px | 16 px on phones; 14 px at the desk |
  | Small text | 12 px | 13 px everywhere, for sunlight |
  | Input and outlined-button borders | — | `#80868f`, 3.7:1, meeting the 3:1 controls rule; panel edges stay quiet |
  | Status | — | Never colour alone: every state carries a glyph and a word |

- **Light theme only.** A dark theme can follow if Carson wants one for evenings; the logo already has dark versions.

### The five screens

| Screen | File | The one question | The finding it leads with |
|---|---|---|---|
| Project overview | [mock/index.html](mock/index.html) | Can this job move to ordering, and what holds it? | 3 d 13 h 45 m until the last window ends at midnight Mon Nov 9; the release time is unknown until mail grace is set |
| Roof history | [mock/history.html](mock/history.html) | What has been done to this roof, and who says so? | The 2009 reroof has two sources that disagree; both are kept, and Carson's selection is shown with his reason |
| Measurements | [mock/measurements.html](mock/measurements.html) | Are the sections measured well enough to price? | Section C at 8/12 leaves labor (LAB-4, LAB-6) and the pitch add-on (PRC-3) unknown, so the quote total is incomplete |
| Leads | [mock/leads.html](mock/leads.html) | Who needs a call today? | 1 overdue and 3 due today, out of 9 open |
| Crew job view | [mock/crew.html](mock/crew.html) | What do I shoot today, and is it saved? | 16 photos: 11 synced, 1 uploading, 3 queued, 1 failed with Retry; no prices anywhere (FX02) |

### Coverage

What the draft covers and what it leaves out.

- **Covered:**
  - the B Overview and Roof History screens that b1-slice.md names, plus Measurements, Leads and the crew job view from the plan;
  - each at desktop, tablet and phone widths.
- **States shown:**
  - real zeros ($0.00 invoiced);
  - unknowns (labor above 7/12, the pitch add-on, the waste factor, mail grace, the deposit);
  - held and pending counsel;
  - disabled with a reason ("Order materials", "Sign ready to install");
  - the four photo states;
  - an empty stage ("No photos yet");
  - an owner who is not on file ("Owner not on file": names are never pulled from public records).
- **Not drawn yet:**
  - loading, error and first-run states;
  - the Map and Organizer screens;
  - the Quote, Agreement, Money, Photos and Crew tabs;
  - settings, sign-in and the crew's offline banner.

  The Project tabs without a screen show as plain labels.
- **Stage names are proposals:**
  - Lead, Inspection, Quote, Agreement, Materials, Install, Closeout, Paid;
  - the eight names are Carson's decision (data-model.md open item 1).

### Checks

| Check | Result |
|---|---|
| Design inspector, app rules, at 1440, 768 and 390 px | All five screens: 0 FAIL, 0 WARN |
| Design lint, app rules, on `mock/` and `tokens.css` | 0 FAIL, 0 WARN. Zero-padded dates and clock times carry a reasoned ignore comment |
| Contrast (`tests/unit/design-tokens.test.ts`) | 21 colour pairs pass: text 4.5:1 or more, controls 3:1 or more; tokens.css matches tokens.json |
| Touch targets, measured in Chromium | 123 controls across the five screens at 1440 and 390 px: none under 48 × 48 |
| Hover-only information | None: no tooltips; hover changes only fills and colours |
| The data adds up (`console.assert` in `mock/data.js`) | All pass, including the 25.00 sq contract of $9,250.00 at PRC-1 and the clock ends: Sun Nov 8, 4:20 p.m. and midnight ending Mon Nov 9 |

### Sample data to replace

Everything in [mock/data.js](mock/data.js) is invented. None of it is a decision.
- **Names:**
  - people: Dana Lindqvist, Ray Vander Pol, Arne Solberg, Nate Sorensen, Mateo Ruiz and the nine lead names;
  - addresses: every "Example" street;
  - phone numbers: all in the fictional 605-555-01xx range.
- **Dates and history:** the job dates, the roof-history entries, the lead activity and the photo times.
- **Measurements:** the 2207 Example Ave sections and their draft values. The lidar draft comes with T16.
- **Constants:** the values are the real constants.md v0.2 values. The unset ones show as unknown, as the app will show them.

### Open items for Carson

1. Change anything: hue, logo, typeface, layout or wording.
2. The eight stage names (data-model.md open item 1).
3. Whether the crew view shows the customer's phone number, or only a call button.
4. Whether a dark theme is wanted.
