/**
 * The map's credit lines, per source (map toolbar, 2026-11-28; docs/plan/map-toolbar-spec.md §8.1, §8.2 D3 to D8b,
 * R4; Q19, Carson 2026-11-17). Each licence's line appears word for word inside the live map area (the MapLibre
 * attribution control) and on a credits page, and no third-party name appears anywhere else. The line for a source
 * shows only while that source is on the map.
 *
 * Two forms, each a table of one HTML line per source:
 * - draft (DRAFT_CREDITS, here): the static Draft 1, which allows no link and no outside address, so every line is
 *   plain text;
 * - live (LIVE_CREDITS, in credits-live.ts): the AWS app, with links where the source's own line has them (D3 as the
 *   street map's TileJSON serves it).
 * This module holds no outside address, so the draft bundle never carries one (§11.7: draft:check fails any http(s)
 * string). Only the AWS app imports credits-live.ts; no shared module does (tests/unit/live-map.test.ts).
 *
 * The attribution control is always visible (never compact) and holds the lines plus a neutral "Full credits" link to
 * the credits page; it holds no MapLibre link, whose notice goes in THIRD_PARTY_NOTICES instead (D12). A41 checks each
 * line against its licence text.
 */

export type CreditSource = "street" | "aerial" | "buildings" | "reports" | "radar" | "outlook" | "warnings";

export interface CreditLine {
  source: CreditSource;
  /** The spec row that governs the line. */
  row: "D3" | "D4" | "D5" | "D6" | "D7" | "D8" | "D8b";
  /** Draft form, plain text: no link and no outside address. */
  draft: string;
}

/** The order the lines show in, and their draft words (§8.2). */
export const CREDITS: readonly CreditLine[] = [
  { source: "street", row: "D3", draft: "OpenFreeMap · © OpenMapTiles.org · © OpenStreetMap contributors, ODbL (openstreetmap.org/copyright)" },
  { source: "aerial", row: "D4", draft: "Aerial photo: USDA NAIP 2023" },
  { source: "buildings", row: "D5", draft: "Buildings: USA Structures, ORNL / FEMA (CC BY 4.0)" },
  { source: "reports", row: "D6", draft: "Storm reports: NOAA/NWS SPC" },
  { source: "radar", row: "D7", draft: "Radar hail: derived from NOAA MRMS. Not endorsed by NOAA." },
  { source: "outlook", row: "D8b", draft: "Source: NOAA/NWS Storm Prediction Center. Not endorsed by NOAA." },
  { source: "warnings", row: "D8", draft: "Source: NOAA/NWS. Not endorsed by NOAA." },
];

/** D6 (Proposed): on the credits page, the storm layers also carry the combined line MX §4.2 sets. */
export const STORM_CREDITS_PAGE_LINE = "Source: NOAA/NWS Storm Prediction Center; NOAA MRMS. Not endorsed by NOAA.";

/** The neutral words of the link to the credits page (§8.1: not "Map and data credits", which names the pinned popover). */
export const FULL_CREDITS = "Full credits";

/** One form's lines: each source's line as HTML. */
export type CreditTable = Readonly<Record<CreditSource, string>>;

/** Plain text made safe to place in HTML. */
export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The draft form: every line as escaped plain text. */
export const DRAFT_CREDITS: CreditTable = Object.freeze(Object.fromEntries(CREDITS.map((c) => [c.source, escapeHtml(c.draft)])) as Record<CreditSource, string>);

/** A line's HTML as plain text, for the credits page and tests: tags dropped, the few entities the lines use read back. */
export function creditText(html: string): string {
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/&copy;/g, "©")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

/** The lines (as HTML) of a form for the sources that show, in the CREDITS order. */
export function creditLines(table: CreditTable, sources: Iterable<CreditSource> = CREDITS.map((c) => c.source)): string[] {
  const on = new Set(sources);
  return CREDITS.filter((c) => on.has(c.source)).map((c) => table[c.source]);
}

/** Every source's line in a form, tagged with its source, for the live map engine's `attribution.lines`. */
export function attributionLines(table: CreditTable): Array<{ source: CreditSource; html: string }> {
  return CREDITS.map((c) => ({ source: c.source, html: table[c.source] }));
}

/**
 * The always-visible attribution content (§8.1): the given lines (HTML, as creditLines gives them), then the neutral
 * "Full credits" link to the credits page, joined with " | " as MapLibre joins entries. It names no MapLibre and links
 * nowhere but the lines' own links and the credits page.
 */
export function attributionHtml(lines: readonly string[], creditsHref: string): string {
  return [...lines.filter((l) => l.trim() !== ""), `<a href="${escapeHtml(creditsHref)}">${FULL_CREDITS}</a>`].join(" | ");
}

/** The credits page's rows in a form: every source's line, then the combined storm line (D6). Plain text. */
export function creditsPage(table: CreditTable): Array<{ source: CreditSource | "storms"; row: string; text: string }> {
  return [...CREDITS.map((c) => ({ source: c.source, row: c.row, text: creditText(table[c.source]) })), { source: "storms" as const, row: "D6", text: STORM_CREDITS_PAGE_LINE }];
}
