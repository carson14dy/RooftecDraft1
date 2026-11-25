# Rooftec design system (as built, Dashboard and Pipeline tab, v31 + accessibility pass)

Light only. Calm near-white page, white cards, one family (IBM Plex Sans) with IBM Plex Mono for numbers, IDs and times.
Stage colors carry meaning; everything else is neutral. Tokens below are declared as CSS custom properties on `:root`
in each artboard's `<helmet><style>`; stylesheet rules use them. Inline style attributes still carry literal values.

## Stage palette

Twelve detailed stages (project pages, Pipeline tab tree, schedule, Projects, map pins, leaderboards) and five top-level
stages (dashboard Pipeline card, Pipeline tab top row). White glyph on every badge. Badges are SVG symbols:
`rts-<id>` small cut (14–20 px), `rtr-<id>` regular cut with sheen and hairline (22 px and up), `rtg-<id>` glyph only,
`rtp-leads` map pin. Fill uses sRGB with a Display P3 override (`style="fill:color(display-p3 …)"`).

| Token | Stage | sRGB | Display P3 | Glyph |
|---|---|---|---|---|
| `--st-opportunity-leads` | Opportunity Leads | `#2E6BFF` | 0.19 0.41 1 | binoculars |
| `--st-leads` | Leads | `#7A1FC2` | 0.45 0 0.83 | person |
| `--st-inspection` | Inspection | `#FF6800` | 1 0.45 0 | magnifier with roof chevron |
| `--st-quote` | Quote | `#FFBA0A` | 1 0.73 0 | dollar sign (regular cut: on a sheet) |
| `--st-proposal` | Proposal | `#00A0A8` | 0 0.62 0.66 | envelope with letter |
| `--st-agreement` | Agreement | `#10236C` | 0 0.13 0.45 | pen on a signature line |
| `--st-materials` | Materials | `#6B4A27` | 0.42 0.29 0.14 | stacked shingle bundles |
| `--st-install` | Install | `#B3381C` | 0.7 0.2 0.11 | house |
| `--st-closeout` | Closeout | `#977909` | 0.58 0.48 0.02 | clipboard with check |
| `--st-paid` | Paid | `#0FA14A` | 0.11 0.64 0.25 | check in a circle |
| `--st-follow-up` | Follow Up | `#FF6FB5` | 1 0.4 0.72 | loop arrow with center dot |
| `--st-lost-dead` | Lost & Dead (exit) | `#7C7C82` | (sRGB only) | slashed circle |

Top-level stages wear the badge of the step they are named for: Leads = Leads, Bids = Quote (first step), Agreement = Agreement,
Install = Install, Closeout = Closeout, Lost & Dead = Lost & Dead. Groups: Leads (Opportunity Leads, Leads, Inspection) ·
Bids (Quote, Proposal) · Agreement · Install (Materials, Install) · Closeout (Closeout, Paid, Follow Up) · exit.
Tree lines in the Pipeline tab use the parent's color (Bids lines `#C98F00`, a darker yellow for visibility); the gray
track (`#C9D1DA`, chevrons `--chev`) shows order of work. Schedule events use a 7% tint of their stage color as fill.
Red is reserved for alerts (`--alert` `#FF3B30`, text `--alert-ink` `#C81E1E`), never a stage.

## Neutrals

| Token | Value | Use |
|---|---|---|
| `--ink` | `#0F1B2A` | primary text, dark buttons, selected date |
| `--ink-2` | `#3B4A5A` | secondary labels on white |
| `--muted` | `#4B5968` | captions, meta text (7:1 on white) |
| `--muted-2` | `#5C6673` | search placeholder and icon |
| `--subtle` | `#8A97A6` | chevrons, disclosure icons |
| `--chev` | `#9AA6B3` | pipeline arrowheads |
| `--white` | `#FFFFFF` | cards, menus, sheets |
| `--page` / `--page-top` / `--page-bottom` | `#F6F7F9` / `#FBFBFC` / `#F4F5F8` | page background (vertical gradient) |
| `--well` | `#F1F4F7` | map well, image wells |
| `--fill` | `#ECEEF2` | search field |
| `--track` | `#E9ECF0` | progress bar track |
| `--line-faint` / `--line-soft` / `--line` / `--hair` / `--line-strong` / `--line-2` | `#F1F3F6` / `#EEF0F3` / `#E3E7EC` / `#DCE1E7` / `#C9D2DB` / `#B6C1CC` | dividers, card hairline, control borders, strongest borders |
| `--hover` / `--hover-2` / `--pressed` | `#F1F4F8` / `#F4F7FB` / `#EDF2F8` | hover and pressed fills |
| `--select` / `--select-2` | `#E6EDF6` / `#E6EDF5` | current nav item, checked menu item, counts |
| `--navy-2` | `#1E3A5F` | dark hover, on-pace bars |
| `--good` / `--warn` | `#15803D` / `#B45309` | entered-arrows / behind-pace bars |
| `--selection` | `#CFE0FB` | text selection |

## Surfaces, radii, shadows

- Card: `--white`, 1px `--line` hairline, radius 16, padding 12/14/14, shadow `0 1px 2px rgba(15,27,42,.04), 0 6px 20px -10px rgba(15,27,42,.12)`.
  Hover on a card's title link: border `--line-strong`, shadow `0 1px 2px rgba(15,27,42,.05), 0 10px 28px -10px rgba(15,27,42,.2)`.
- Menu: radius 12, 1px `--hair`, shadow `0 12px 32px -6px rgba(15,27,42,.18), 0 2px 6px rgba(15,27,42,.06)`; items radius 8.
- Sheet (dialog): radius 16, shadow `0 24px 60px -12px rgba(15,27,42,.32), 0 2px 8px rgba(15,27,42,.08)`, scrim `rgba(15,27,42,.28)`.
- Radii: badge squircle (path `rt-sq`), pill 999, nav/menu items 8–9, buttons 8–10, cards 16, sidebar card 16, foot card 14, right rail 24.

## Type

IBM Plex Sans 400/500/600/700; IBM Plex Mono 400/500/600 with tabular numbers for counts, IDs, times.

| Role | Size / line | Weight |
|---|---|---|
| Page title (h1) | 20 / 26, −0.02em | 600 |
| Card title (h2) | 15 / 20, −0.01em | 600 |
| Body, list rows | 13 / 16–19 | 400–600 |
| Meta, captions, stage names | 12 / 15–16 | 400–500 |
| Small labels, badges, times | 11 / 13–14 (floor) | 500–600 |
| Pipeline counts | 15–18 mono | 600 |

## Spacing and layout

4 px base: 2, 4, 6, 8, 10, 12, 14, 16. Grid gap 12; card padding 12–14; page gutter 12–16.
Desktop dashboard: sidebar 168 (collapsed 48), right rail 48, main grid columns 1.2fr / 1.06fr / .94fr:
Pipeline across the top; Schedule over Productivity on the left; Projects and Opportunity leads; Team Hub across the bottom.
Breakpoints: 1180 (two columns), 820 (one column), 600 (phone header and toolbar strip).

## Touch and focus

- Desktop (pointer: fine): controls ≥ 24 × 24; nav rows and buttons 34–36; text links get invisible padding with matching negative margin.
- Touch (pointer: coarse): every control ≥ 44 × 44 (nav rows, menu items, segmented buttons, date-strip days, chips, schedule rows and actions, checkboxes, map pins, header buttons).
- Schedule checkboxes: the label is the hit area and draws the 18 px circle; the native input covers it (opacity 0) for keyboard and screen readers.
- Focus: 2 px `--ink` outline, 2 px offset (inset −2 px inside menus). Hover styles only under `(hover: hover) and (pointer: fine)`.
- Motion: 120–260 ms ease-out; sidebar width uses `cubic-bezier(.32,.72,0,1)`; all transitions off under `prefers-reduced-motion`.
