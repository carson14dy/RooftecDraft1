/**
 * A storm day on the live map, from packed or served data (map toolbar, 2026-11-28; docs/plan/map-toolbar-spec.md
 * §2.1 O6 to O9, §3 K1, K4, K5, §5.1 S0b, S0c, §5.3; decision 9 (a)). Pure code: no I/O, no MapLibre, no DOM.
 *
 * Three storm classes are never mixed (R2): reports (preliminary, from a spotter or the weather service), radar
 * estimates (MRMS MESH) and forecasts (SPC outlooks). A missing value stays missing (R1): a hail report with no size
 * reads "size unknown", a wind report with no speed reads "speed unknown" and is still shown, an MRMS cell of −1 (no
 * estimate computed) is counted but never drawn and never read as "no hail", and −3 (outside radar coverage) is drawn
 * hatched. Outside the stored storm area nothing is stored, so the map hatches it and says so (§5.3).
 *
 * Several storm days at once (§5.4 S2, 2026-11-29): radarDaysMerge gives each cell its highest estimate and the day
 * it came from, and keeps every unknown day unknown (−3, any other value that is not an estimate, a day with no grid);
 * radarSpot and radarSpotLine give the building drawer each day's band or that day's unknown line.
 */

import { outageFor } from "@rooftec/domain";

// ---- Settings from docs/spec/constants.md -------------------------------------------------------------------------

/** STM-1 and STM-2 (Carson, 2026-11-17): the hail shading steps, in inches. tests/unit/storm-day.test.ts checks them against constants.md. */
export const RADAR_STEPS_IN = [1, 2] as const;
/** STM-3 (Carson, 2026-11-17): wind of 58 mph and over carries the wind mark. It never hides a report (O9). */
export const WIND_MARK_MPH = 58;

export const MM_PER_INCH = 25.4;

// ---- Reports ------------------------------------------------------------------------------------------------------

export type StormKind = "hail" | "wind" | "tornado";

/**
 * One storm report, as the pack's storms.json holds it (`time`) or as the server sends it (`occurredAt`). Named fields
 * only: no comment or remark text.
 */
export interface StormPoint {
  id: string;
  kind: StormKind;
  /** The UTC instant of the report (storms.json). */
  time?: string;
  /** The UTC instant of the report (the server's name). */
  occurredAt?: string;
  /** Hail in inches; wind in mph; null where the source says UNK. */
  magnitude: number | null;
  /** A tornado's strength, as the source gives it. */
  fScale?: string | null;
  place?: string | null;
  county?: string | null;
  lat: number;
  lon: number;
  /** True for a preliminary report (the SPC daily files, §5.3): its popover line carries the pinned note "early report". */
  preliminary?: boolean;
  /**
   * The storm day the report belongs to (YYYY-MM-DD), as the pack's day file names it, so the marks of several days
   * can be labelled by date (S2). It is the storm day, not the date the report came in (reportWhen gives that).
   */
  day?: string;
}

/** The pinned report note for a preliminary report (registry MAP_REPORTS r1 and the wind report, S0b's {note}). */
export const EARLY_REPORT = "early report";

export const KIND_WORDS: Record<StormKind, string> = { hail: "Hail", wind: "Wind", tornado: "Tornado" };

/** The letter on a report's map mark (O6): H, W or T. */
export function reportLetter(r: Pick<StormPoint, "kind">): string {
  return KIND_WORDS[r.kind].charAt(0);
}

/** The report's instant, whichever name it came under. */
export function reportInstant(r: Pick<StormPoint, "time" | "occurredAt">): string {
  return r.time ?? r.occurredAt ?? "";
}

/** A step in inches as the pinned band and tile words print it: "1", "2", "1.75". */
export function inches(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/**
 * A reported hail size in inches, to two places as the app's other storm words print it (packages/domain reportWords,
 * BuildingPanel): "1.75", "1.50", "1.00". The pinned examples (1.25, 1.75) read the same either way.
 */
export function reportedInches(n: number): string {
  return n.toFixed(2);
}

/** A tornado with no strength given, in the domain's words (packages/domain reportWords). */
export const TORNADO_NOT_RATED = "strength not rated";

/**
 * A report's size in words (O6, O9, R1): hail "1.75 in reported" or "size unknown"; wind "62 mph" or "speed unknown";
 * a tornado its strength as given, or "strength not rated".
 */
export function reportSize(r: Pick<StormPoint, "kind" | "magnitude" | "fScale">): string {
  if (r.kind === "hail") return r.magnitude === null || !Number.isFinite(r.magnitude) ? "size unknown" : `${reportedInches(r.magnitude)} in reported`;
  if (r.kind === "wind") return r.magnitude === null || !Number.isFinite(r.magnitude) ? "speed unknown" : `${Math.round(r.magnitude)} mph`;
  return r.fScale ? r.fScale : TORNADO_NOT_RATED;
}

/** Whether a wind report carries the "58 mph and over" mark (STM-3). A report with no speed never does. */
export function windMarked(r: Pick<StormPoint, "kind" | "magnitude">): boolean {
  return r.kind === "wind" && r.magnitude !== null && Number.isFinite(r.magnitude) && r.magnitude >= WIND_MARK_MPH;
}

// ---- Days and times -----------------------------------------------------------------------------------------------

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function utcDate(dateIso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  const d = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : new Date(NaN);
  if (!m || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== dateIso) throw new RangeError(`not a YYYY-MM-DD date: ${dateIso}`);
  return d;
}

/** "Jul 9" for 2025-07-09: the short date the Map key's radar lines use (K1). */
export function shortDay(dateIso: string): string {
  const d = utcDate(dateIso);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** "Wed Jul 9, 2025": the day label in the pinned form ("Fri Nov 13, 2026"). */
export function dayLabel(dateIso: string): string {
  const d = utcDate(dateIso);
  return `${WEEKDAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

/** "Wed Jul 9": the day label with its year dropped, as the pinned report words use it. */
export function dayLabelShort(dateIso: string): string {
  return dayLabel(dateIso).replace(/, \d{4}$/, "");
}

/**
 * The storm day an instant belongs to. A storm day runs from 12:00 UTC to 12:00 UTC the next day, named for the day
 * it starts (S0). In Sioux Falls that is 6 am to 6 am in winter (CST) and 7 am to 7 am in summer (CDT); the pinned S0
 * words say "about 6 am to 6 am Sioux Falls time".
 */
export function stormDayOf(instantIso: string): string {
  const t = Date.parse(instantIso);
  if (Number.isNaN(t)) throw new RangeError(`not an instant: ${instantIso}`);
  return new Date(t - 12 * 3_600_000).toISOString().slice(0, 10);
}

const LOCAL = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit", hour: "numeric", minute: "2-digit", hour12: true });

function localParts(instantIso: string) {
  const t = Date.parse(instantIso);
  if (Number.isNaN(t)) throw new RangeError(`not an instant: ${instantIso}`);
  const parts = Object.fromEntries(LOCAL.formatToParts(new Date(t)).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute} ${String(parts.dayPeriod).toLowerCase()}` };
}

/** "4:52 pm": an instant as a clock time in Sioux Falls, as the pinned report words print it. */
export function reportTime(instantIso: string): string {
  return localParts(instantIso).time;
}

/**
 * "Thu Jul 10, 12:42 am": when a report came in, as a date and clock time in Sioux Falls, without the year, as the
 * pinned report words print it. The date is the report's own local date, never the storm day's (R2: each value shows
 * its true time). A storm day runs to 12:00 UTC (6 am CST, 7 am CDT in Sioux Falls), so a report after midnight
 * belongs to the day before but came in on its own date.
 */
export function reportWhen(r: Pick<StormPoint, "time" | "occurredAt">): string {
  const p = localParts(reportInstant(r));
  return `${dayLabelShort(p.date)}, ${p.time}`;
}

// ---- Report words (O6, S0b) ---------------------------------------------------------------------------------------

/** The report popover's title (S0b): "Hail report". */
export function reportTitle(r: Pick<StormPoint, "kind">): string {
  return `${KIND_WORDS[r.kind]} report`;
}

/**
 * A report mark's screen-reader label (O6): "{Kind} report, {size or 'size unknown'}, {day}, {time}. Open the report".
 * The day and time are when the report came in (reportWhen), named without the year as the pinned code names them.
 * With several storm days on the map (S2, Proposed 2026-11-29) the label names the report's storm day first, so each
 * day's marks are told apart: "Hail report, storm day Wed Jul 9, 2025, 1.00 in reported, Thu Jul 10, 12:42 am. Open
 * the report". The storm day comes from the report's own `day`, never from its time.
 */
export function reportAria(r: StormPoint, opts: { stormDay?: boolean } = {}): string {
  const day = opts.stormDay && r.day ? `, storm day ${dayLabel(r.day)}` : "";
  return `${KIND_WORDS[r.kind]} report${day}, ${reportSize(r)}, ${reportWhen(r)}. Open the report`;
}

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase());

/** The report's place parts as the pin lists them: "4 WSW Sioux Falls", "Minnehaha County". */
export function reportPlace(r: Pick<StormPoint, "place" | "county">): string[] {
  const parts: string[] = [];
  if (r.place) parts.push(r.place);
  if (r.county) parts.push(/county$/i.test(r.county) ? r.county : `${titleCase(r.county)} County`);
  return parts;
}

/**
 * The report popover's line (S0b): "{Kind} · {size or 'size unknown'} · {day}, {time} · {place parts} · {note}". The
 * day and time are when the report came in (reportWhen). The note is "early report" for a preliminary report unless
 * another is given ("" for none).
 */
export function reportLine(r: StormPoint, note?: string): string {
  const n = note ?? (r.preliminary ? EARLY_REPORT : "");
  return [KIND_WORDS[r.kind], reportSize(r), reportWhen(r), ...reportPlace(r), ...(n ? [n] : [])].join(" · ");
}

/** The report popover's fixed line (S0b, pinned). */
export const REPORT_CAUTION = "Reported by a spotter or the weather service. A reason to look, not proof that any roof was damaged.";

// ---- The tiles: which reports show (D113.13) ----------------------------------------------------------------------

/** The Reported hail size tile (S0a): "Any size", "1 in or more" or "1.75 in or more". */
export type SizeTile = "Any size" | "1 in or more" | "1.75 in or more";

/** The smallest largest-size a tile asks for, in inches; 0 for Any size (and for a tile this code does not know). */
export function sizeTileMin(tile: string): number {
  return ({ "1 in or more": 1, "1.75 in or more": 1.75 } as Record<string, number>)[tile] ?? 0;
}

/** Whether a day with this largest hail size passes the size tile. A day whose largest size is unknown passes Any size only. */
export function dayPassesSize(largestHailIn: number | null, tile: string): boolean {
  const min = sizeTileMin(tile);
  return !min || (largestHailIn !== null && Number.isFinite(largestHailIn) && largestHailIn >= min);
}

/** The largest known hail size among the reports, in inches; null when no hail report gives a size. */
export function largestHail(reports: readonly Pick<StormPoint, "kind" | "magnitude">[]): number | null {
  let max: number | null = null;
  for (const r of reports) if (r.kind === "hail" && r.magnitude !== null && Number.isFinite(r.magnitude)) max = max === null ? r.magnitude : Math.max(max, r.magnitude);
  return max;
}

/** The Kind tiles as the board keeps them ({Hail, Wind, Tornado}); lower-case keys are read too. */
export type KindTiles = Partial<Record<"Hail" | "Wind" | "Tornado" | StormKind, boolean>>;

const kindOn = (kinds: KindTiles, kind: StormKind) => kinds[KIND_WORDS[kind] as "Hail"] === true || kinds[kind] === true;

/**
 * The report points to draw for a day (D113.13, pinned pgRepsOn): each kind follows its Kind tile, and the size tile
 * filters hail by the DAY's largest size, not each report's. While the day passes the tile, every hail point shows,
 * size-unknown ones included; when it does not, no hail point shows. Wind and tornado points follow their tiles only.
 * `day.largestHailIn` is the day's largest size in inches (null when unknown); a pinned-shape `largest` string
 * ("1.75 in reported", "size unknown") is read when it is absent.
 */
export function reportsShown<T extends Pick<StormPoint, "kind">>(reports: readonly T[], kinds: KindTiles, sizeTile: string, day: { largestHailIn?: number | null; largest?: string }): T[] {
  const largest = day.largestHailIn !== undefined ? day.largestHailIn : Number.isFinite(parseFloat(day.largest ?? "")) ? parseFloat(day.largest!) : null;
  const hailOk = dayPassesSize(largest, sizeTile);
  return reports.filter((r) => kindOn(kinds, r.kind) && (r.kind !== "hail" || hailOk));
}

/**
 * The wind reports' speed in words (decision 9 (a), R1: a speed that is unknown is never hidden), or null with none.
 * One report: its own speed, "61 mph" or "speed unknown". Several: "largest 61 mph", with "(2 speed unknown)" when some
 * give no speed, or "speed unknown" when none gives one. Never a single speed that reads as if every report had it.
 */
export function windWords(reports: readonly Pick<StormPoint, "kind" | "magnitude">[]): string | null {
  const winds = reports.filter((r) => r.kind === "wind");
  if (!winds.length) return null;
  if (winds.length === 1) return reportSize(winds[0]!);
  const speeds = winds.filter((r) => r.magnitude !== null && Number.isFinite(r.magnitude)).map((r) => r.magnitude as number);
  if (!speeds.length) return "speed unknown";
  const unknown = winds.length - speeds.length;
  return `largest ${Math.round(Math.max(...speeds))} mph${unknown ? ` (${unknown} speed unknown)` : ""}`;
}

/**
 * A day's counts in the pinned day-row shape (STORMS.days: hail, largest, wind, windNote, tornado, radar), so the
 * pinned row words print for it. `largest` is "1.75 in" or "size unknown"; `windNote` is windWords() for the day's wind
 * reports ("61 mph" for one, "largest 61 mph (1 speed unknown)" for several), or null with no wind report; `radar` is "radar estimate stored" or
 * "no radar estimate stored". `outage` is the radar coverage flag for a day inside a known radar outage (§5.3: the
 * domain's "Sioux Falls radar (KFSD) outage: estimates for these dates may miss hail"), or null; the date is required
 * so the flag is never left off by accident.
 */
export function dayFacts(reports: readonly StormPoint[], opts: { date: string; radarStored: boolean }) {
  const count = (k: StormKind) => reports.filter((r) => r.kind === k).length;
  const big = largestHail(reports);
  utcDate(opts.date); // refuses a date that is not YYYY-MM-DD, so a bad date never reads as "no outage"
  return {
    hail: count("hail"),
    largest: big === null ? "size unknown" : `${reportedInches(big)} in`,
    largestHailIn: big,
    wind: count("wind"),
    windNote: windWords(reports),
    tornado: count("tornado"),
    radar: opts.radarStored ? "radar estimate stored" : "no radar estimate stored",
    outage: outageFor(opts.date),
  };
}

/**
 * A stored storm day with no report in the service area (a radar-only day: the report files were read and held none
 * there). Proposed words, 2026-11-29. They never say "no storm" or "no hail": the day row's note, beside the pinned
 * "radar estimate stored", and the "On the map" box line, whose second sentence follows the pinned S0d "That is not
 * the same as no storms." The SPC daily hail files list hail of 1 in and over only, so a smaller stone is never in them.
 */
export const NO_REPORT_STORED = "no storm report stored";
export const NO_REPORT_LINE = "No storm report is stored for this storm day. That is not the same as no storms or no hail.";

/** Whether a day's facts hold no report of any kind (the radar-only day): its row then carries NO_REPORT_STORED. */
export function noReportStored(f: { hail: number; wind: number; tornado: number }): boolean {
  return f.hail + f.wind + f.tornado === 0;
}

// ---- Radar bands (O7, O8) -----------------------------------------------------------------------------------------

/** The band words for the steps: with STM-1 and STM-2, "Under 1 in", "1 in to under 2 in", "2 in and larger" (pinned MAP_HAIL). */
export function bandWords(stepsIn: readonly [number, number] | readonly number[] = RADAR_STEPS_IN): [string, string, string] {
  const [a, b] = stepsIn as [number, number];
  return [`Under ${inches(a)} in`, `${inches(a)} in to under ${inches(b)} in`, `${inches(b)} in and larger`];
}

/** The Map key's radar lines for the day on the map (K1, live form): "Jul 9 radar hail: under 1 in", and so on. */
export function radarKeyLines(dateIso: string, stepsIn: readonly number[] = RADAR_STEPS_IN): string[] {
  return bandWords(stepsIn).map((w) => `${shortDay(dateIso)} radar hail: ${w.charAt(0).toLowerCase()}${w.slice(1)}`);
}

/**
 * A MESH grid, as the pack's radar.json holds it (west, north, nx, ny, dlon, dlat) or as the server sends it (west,
 * north, cols, rows, di, dj). Values are millimetres, row by row from the north-west cell, north to south; west and
 * north are the outer cell centres, and each cell spans one step around its centre.
 */
export interface RadarGridInput {
  values: ArrayLike<number>;
  west: number;
  north: number;
  nx?: number;
  ny?: number;
  dlon?: number;
  dlat?: number;
  cols?: number;
  rows?: number;
  di?: number;
  dj?: number;
  /** "mm" where given; any other unit is refused, never guessed. */
  units?: string;
}

type Ring = [number, number][];

export interface RadarBands {
  /**
   * One feature per band that has cells, as a MultiPolygon of merged cells: properties {band: 0 | 1 | 2, words, cells}.
   * With several storm days (radarDaysMerge), one feature per band and source days, and `days` names the day or days
   * the cells' highest estimate came from.
   */
  bands: { type: "FeatureCollection"; features: Array<{ type: "Feature"; properties: { band: 0 | 1 | 2; words: string; cells: number; days?: string[] }; geometry: { type: "MultiPolygon"; coordinates: Ring[][] } }> };
  /** The outer edge of every cell above zero (the hail path's edge, drawn dashed), as a MultiLineString. */
  edge: { type: "FeatureCollection"; features: Array<{ type: "Feature"; properties: { role: "edge" }; geometry: { type: "MultiLineString"; coordinates: Ring[] } }> };
  /**
   * Cells outside radar coverage (−3), merged: drawn hatched, never as no hail. With several storm days
   * (radarDaysMerge), `days` names the chosen days that are unknown at the cells, and kind "unknown" marks cells where
   * one of them holds a value other than −3 that is not an estimate (radarValueKind "other").
   */
  noCoverage: { type: "FeatureCollection"; features: Array<{ type: "Feature"; properties: { kind: "no_coverage" | "unknown"; cells: number; days?: string[] }; geometry: { type: "MultiPolygon"; coordinates: Ring[][] } }> };
  /** Every cell counted: the three bands, zeros, −1 (no estimate computed: counted, never drawn, never "no hail"), −3 and any other value. */
  counts: { cells: number; bands: [number, number, number]; zero: number; noEstimate: number; noCoverage: number; other: number };
  /** The largest estimate above zero, in mm; null when no cell is above zero. */
  maxMm: number | null;
}

/** Grid sizes and steps under either naming. Throws on a grid whose values do not fill it. */
function gridShape(grid: RadarGridInput) {
  const cols = grid.nx ?? grid.cols;
  const rows = grid.ny ?? grid.rows;
  const di = grid.dlon ?? grid.di;
  const dj = grid.dlat ?? grid.dj;
  if (grid.units !== undefined && grid.units !== "mm") throw new RangeError(`radar values in ${grid.units}: only mm is read`);
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || !(di! > 0) || !(dj! > 0)) throw new RangeError("the radar grid has no size or step");
  if (grid.values.length !== cols! * rows!) throw new RangeError(`the radar grid has ${grid.values.length} values for ${cols} × ${rows} cells`);
  return { cols: cols!, rows: rows!, di: di!, dj: dj! };
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

/**
 * What one MESH value is (§5.3, MX §5 rule 2, invariant 6):
 * - "estimate": above zero, an estimate in mm;
 * - "zero": 0, an estimate of no hail (MESH_Max_1440min writes none in the packed grids); counted, not drawn;
 * - "no_estimate": −1, no estimate computed there (no qualifying radar echo; decided 2026-11-08). Counted, not drawn,
 *   never read as "no hail" and never as a gap in coverage;
 * - "no_coverage": −3, outside radar coverage. Unknown: drawn hatched;
 * - "other": anything else, a value that is not a number included (JSON writes a lost value as null). Unknown, never
 *   read as zero.
 */
export type RadarValueKind = "estimate" | "zero" | "no_estimate" | "no_coverage" | "other";

export function radarValueKind(v: unknown): RadarValueKind {
  if (typeof v !== "number" || !Number.isFinite(v)) return "other";
  if (v > 0) return "estimate";
  if (v === 0) return "zero";
  if (v === -1) return "no_estimate";
  if (v === -3) return "no_coverage";
  return "other";
}

/** The band of an estimate in mm for the steps in inches: 0 under STM-1, 1 from STM-1 to under STM-2, 2 from STM-2. */
export function radarBand(mm: number, stepsIn: readonly number[] = RADAR_STEPS_IN): 0 | 1 | 2 {
  return mm >= stepsIn[1]! * MM_PER_INCH ? 2 : mm >= stepsIn[0]! * MM_PER_INCH ? 1 : 0;
}

type Rect = { k: number; c0: number; c1: number; r0: number; r1: number };

/**
 * Merges cells of one class into rectangles: runs of one class along each row, and a run with the same class and
 * columns as one in the row above extends it. Class −1 is not drawn. The rectangles come in a fixed order: by the row
 * where each one ends, then by column.
 */
function mergeRuns(cls: Int32Array, rows: number, cols: number): Rect[] {
  const done: Rect[] = [];
  let open = new Map<string, Rect>();
  for (let r = 0; r < rows; r++) {
    const next = new Map<string, Rect>();
    for (let c = 0; c < cols; ) {
      const k = cls[r * cols + c]!;
      let e = c;
      while (e + 1 < cols && cls[r * cols + e + 1] === k) e++;
      if (k >= 0) {
        const key = `${k}:${c}:${e}`;
        const prev = open.get(key);
        if (prev) {
          prev.r1 = r;
          open.delete(key);
          next.set(key, prev);
        } else next.set(key, { k, c0: c, c1: e, r0: r, r1: r });
      }
      c = e + 1;
    }
    done.push(...open.values());
    open = next;
  }
  done.push(...open.values());
  return done;
}

/**
 * Cell edges in degrees for a grid's west and north cell centres and its steps: column c spans west + (c − 0.5)·di to
 * west + (c + 0.5)·di; row r spans north − (r + 0.5)·dj to north − (r − 0.5)·dj. `rect` is a merged rectangle's ring.
 */
function cellGeometry(west: number, north: number, di: number, dj: number) {
  const x = (c: number) => round6(west + (c - 0.5) * di);
  const y = (r: number) => round6(north - (r - 0.5) * dj);
  const rect = (d: Rect): Ring[] => [[[x(d.c0), y(d.r1 + 1)], [x(d.c1 + 1), y(d.r1 + 1)], [x(d.c1 + 1), y(d.r0)], [x(d.c0), y(d.r0)], [x(d.c0), y(d.r1 + 1)]]];
  return { x, y, rect };
}

/** The outer edge of the cells where `isIn` holds: every cell side between such a cell and one that is not, joined along each grid line. */
function edgeLines(isIn: (i: number) => boolean, rows: number, cols: number, x: (c: number) => number, y: (r: number) => number): Ring[] {
  const above = (r: number, c: number) => r >= 0 && r < rows && c >= 0 && c < cols && isIn(r * cols + c);
  const lines: Ring[] = [];
  for (let b = 0; b <= rows; b++) {
    for (let c = 0; c < cols; ) {
      if (above(b - 1, c) === above(b, c)) {
        c++;
        continue;
      }
      let e = c;
      while (e + 1 < cols && above(b - 1, e + 1) !== above(b, e + 1)) e++;
      lines.push([[x(c), y(b)], [x(e + 1), y(b)]]);
      c = e + 1;
    }
  }
  for (let k = 0; k <= cols; k++) {
    for (let r = 0; r < rows; ) {
      if (above(r, k - 1) === above(r, k)) {
        r++;
        continue;
      }
      let e = r;
      while (e + 1 < rows && above(e + 1, k - 1) !== above(e + 1, k)) e++;
      lines.push([[x(k), y(r)], [x(k), y(e + 1)]]);
      r = e + 1;
    }
  }
  return lines;
}

const edgeFeatures = (lines: Ring[]): RadarBands["edge"]["features"] => (lines.length ? [{ type: "Feature", properties: { role: "edge" }, geometry: { type: "MultiLineString", coordinates: lines } }] : []);

/**
 * Bins a MESH grid into the three bands (O7): above zero and under STM-1, from STM-1 to under STM-2, and STM-2 and
 * larger. Adjacent cells of a band are merged into rectangles (runs along each row, joined down the rows where a run
 * repeats), so a band is a few polygons, not thousands of squares. Zeros and −1 cells are counted and not drawn; −3
 * cells come back separately, to be hatched; any other value is counted as "other" and not drawn. The steps are
 * passed in (constants.md STM-1 and STM-2 by default).
 */
export function radarBandCells(grid: RadarGridInput, stepsIn: readonly number[] = RADAR_STEPS_IN): RadarBands {
  const { cols, rows, di, dj } = gridShape(grid);
  const counts: RadarBands["counts"] = { cells: rows * cols, bands: [0, 0, 0], zero: 0, noEstimate: 0, noCoverage: 0, other: 0 };
  let maxMm: number | null = null;
  // Class per cell: 0, 1, 2 the bands; 3 outside coverage; -1 not drawn.
  const cls = new Int32Array(rows * cols);
  for (let i = 0; i < rows * cols; i++) {
    const v = grid.values[i]!;
    const kind = radarValueKind(v);
    let c = -1;
    if (kind === "estimate") {
      c = radarBand(v, stepsIn);
      counts.bands[c as 0 | 1 | 2]++;
      maxMm = maxMm === null ? v : Math.max(maxMm, v);
    } else if (kind === "zero") counts.zero++;
    else if (kind === "no_estimate") counts.noEstimate++;
    else if (kind === "no_coverage") {
      c = 3;
      counts.noCoverage++;
    } else counts.other++;
    cls[i] = c;
  }

  const { x, y, rect } = cellGeometry(grid.west, grid.north, di, dj);
  const done = mergeRuns(cls, rows, cols);
  const words = bandWords(stepsIn);
  const bands: RadarBands["bands"]["features"] = [];
  for (const b of [0, 1, 2] as const) {
    const polys = done.filter((d) => d.k === b).map(rect);
    if (polys.length) bands.push({ type: "Feature", properties: { band: b, words: words[b], cells: counts.bands[b] }, geometry: { type: "MultiPolygon", coordinates: polys } });
  }
  const gaps = done.filter((d) => d.k === 3).map(rect);
  const noCoverage: RadarBands["noCoverage"]["features"] = gaps.length
    ? [{ type: "Feature", properties: { kind: "no_coverage", cells: counts.noCoverage }, geometry: { type: "MultiPolygon", coordinates: gaps } }]
    : [];

  // The hail path's outer edge: every cell side between a cell above zero and one that is not.
  const edge = edgeFeatures(edgeLines((i) => cls[i]! >= 0 && cls[i]! <= 2, rows, cols, x, y));

  return { bands: { type: "FeatureCollection", features: bands }, edge: { type: "FeatureCollection", features: edge }, noCoverage: { type: "FeatureCollection", features: noCoverage }, counts, maxMm };
}

// ---- Several storm days on the map (S2) ---------------------------------------------------------------------------

/** One chosen storm day and its stored MESH grid, or null when no grid is stored for that day. */
export interface RadarDay {
  /** The storm day, YYYY-MM-DD. */
  day: string;
  grid: RadarGridInput | null;
}

/**
 * Several storm days' radar as one map layer (S2), in the RadarBands shape so the map draws it as it draws one day.
 * `bands` and `noCoverage` features carry `days`; `counts` counts each cell once per class it belongs to (a cell with
 * an estimate from one day and −3 on another counts in a band and in noCoverage).
 */
export interface RadarDaysMerge extends RadarBands {
  /** The chosen days in the order given: whether a grid is stored, and the day's largest estimate above zero (null for none). */
  days: Array<{ day: string; stored: boolean; maxMm: number | null }>;
  /** The chosen days with no stored grid, in the order given: unknown at every cell ("No radar estimate for {day}"). */
  missingDays: string[];
  /** The day or days whose grid holds maxMm, earliest first; empty when no cell is above zero. */
  maxDays: string[];
  /**
   * With several days: every cell side between two cells whose estimates came from different days (S2), as one
   * MultiLineString (role "dayEdge"), so each day's area has an edge of its own inside the outer edge. Empty for one day.
   */
  dayEdge: { type: "FeatureCollection"; features: Array<{ type: "Feature"; properties: { role: "dayEdge" }; geometry: { type: "MultiLineString"; coordinates: Ring[] } }> };
}

const byDate = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Several storm days' MESH grids merged cell by cell (S2; the rule is Proposed, 2026-11-29). Pure: no I/O.
 * - A cell shows its highest estimate above zero among the chosen days, in that estimate's band, with the day it
 *   came from. Days that tie (values are stored to 0.1 mm) are all named, earliest first: none is picked silently.
 * - −1 (no estimate computed) and 0 add no estimate, are not unknown and are not drawn, as on one day.
 * - −3 and any other value that is not an estimate make that day unknown at the cell. The cell is hatched with
 *   `days` naming the unknown days, even where another day gives it an estimate: the maximum never drops an unknown
 *   day. Kind "no_coverage" when every unknown day there is −3, "unknown" when one holds another value.
 * - A chosen day with no stored grid is unknown everywhere. It is named once in `missingDays`, not hatched cell by
 *   cell, so the other days stay readable.
 * Grids are merged only when they line up (the same size, steps and outer cell centres); others are refused, never
 * resampled. With one day the bands, edge and hatch are radarBandCells' own, plus `days`; a value radarBandCells
 * counts as "other" is also hatched here, as unknown. A day may be chosen once only.
 */
export function radarDaysMerge(chosen: readonly RadarDay[], stepsIn: readonly number[] = RADAR_STEPS_IN): RadarDaysMerge {
  const seen = new Set<string>();
  for (const d of chosen) {
    utcDate(d.day);
    if (seen.has(d.day)) throw new RangeError(`the storm day ${d.day} is chosen twice`);
    seen.add(d.day);
  }
  const missingDays = chosen.filter((d) => !d.grid).map((d) => d.day);
  // Earliest first, so every list of days below reads in date order.
  const stored = chosen.filter((d): d is RadarDay & { grid: RadarGridInput } => d.grid !== null).sort((a, b) => byDate(a.day, b.day));
  const counts: RadarBands["counts"] = { cells: 0, bands: [0, 0, 0], zero: 0, noEstimate: 0, noCoverage: 0, other: 0 };
  const dayMax = new Map<string, number | null>(chosen.map((d) => [d.day, null]));
  const result = (bands: RadarBands["bands"]["features"], edge: RadarBands["edge"]["features"], noCoverage: RadarBands["noCoverage"]["features"], maxMm: number | null, dayEdge: Ring[] = []): RadarDaysMerge => ({
    bands: { type: "FeatureCollection", features: bands },
    edge: { type: "FeatureCollection", features: edge },
    dayEdge: { type: "FeatureCollection", features: dayEdge.length ? [{ type: "Feature", properties: { role: "dayEdge" }, geometry: { type: "MultiLineString", coordinates: dayEdge } }] : [] },
    noCoverage: { type: "FeatureCollection", features: noCoverage },
    counts,
    maxMm,
    days: chosen.map((d) => ({ day: d.day, stored: d.grid !== null, maxMm: dayMax.get(d.day) ?? null })),
    missingDays,
    maxDays: maxMm === null ? [] : stored.filter((d) => dayMax.get(d.day) === maxMm).map((d) => d.day),
  });
  if (!stored.length) return result([], [], [], null);

  const shape = gridShape(stored[0]!.grid);
  for (const d of stored.slice(1)) {
    const s = gridShape(d.grid);
    if (s.cols !== shape.cols || s.rows !== shape.rows || s.di !== shape.di || s.dj !== shape.dj || d.grid.west !== stored[0]!.grid.west || d.grid.north !== stored[0]!.grid.north) {
      throw new RangeError(`the radar grids of ${stored[0]!.day} and ${d.day} do not line up: several days are merged only on one grid`);
    }
  }
  const { cols, rows, di, dj } = shape;
  const n = rows * cols;
  counts.cells = n;
  // A class per merged cell: an id for each (band, source days) and each (unknown kind, unknown days); -1 for none.
  const bandCls = new Int32Array(n).fill(-1);
  const gapCls = new Int32Array(n).fill(-1);
  const bandIds = new Map<string, number>();
  const bandOf: Array<{ band: 0 | 1 | 2; days: string[]; cells: number }> = [];
  const gapIds = new Map<string, number>();
  const gapOf: Array<{ kind: "no_coverage" | "unknown"; days: string[]; cells: number }> = [];
  let maxMm: number | null = null;
  for (let i = 0; i < n; i++) {
    let best = 0;
    const from: string[] = [];
    const unknown: string[] = [];
    let zero = false;
    let noCov = false;
    let other = false;
    for (const d of stored) {
      const v = d.grid.values[i]!;
      const kind = radarValueKind(v);
      if (kind === "estimate") {
        const m = dayMax.get(d.day);
        dayMax.set(d.day, m === null || m === undefined ? v : Math.max(m, v));
        if (v > best) {
          best = v;
          from.length = 0;
          from.push(d.day);
        } else if (v === best) from.push(d.day);
      } else if (kind === "zero") zero = true;
      else if (kind === "no_coverage") {
        noCov = true;
        unknown.push(d.day);
      } else if (kind === "other") {
        other = true;
        unknown.push(d.day);
      }
    }
    if (from.length) {
      const band = radarBand(best, stepsIn);
      counts.bands[band]++;
      maxMm = maxMm === null ? best : Math.max(maxMm, best);
      const key = `${band}:${from.join(",")}`;
      let id = bandIds.get(key);
      if (id === undefined) {
        id = bandOf.push({ band, days: [...from], cells: 0 }) - 1;
        bandIds.set(key, id);
      }
      bandOf[id]!.cells++;
      bandCls[i] = id;
    } else if (!unknown.length) {
      if (zero) counts.zero++;
      else counts.noEstimate++;
    }
    if (noCov) counts.noCoverage++;
    if (other) counts.other++;
    if (unknown.length) {
      const kind = other ? "unknown" : "no_coverage";
      const key = `${kind}:${unknown.join(",")}`;
      let id = gapIds.get(key);
      if (id === undefined) {
        id = gapOf.push({ kind, days: [...unknown], cells: 0 }) - 1;
        gapIds.set(key, id);
      }
      gapOf[id]!.cells++;
      gapCls[i] = id;
    }
  }

  const { x, y, rect } = cellGeometry(stored[0]!.grid.west, stored[0]!.grid.north, di, dj);
  const words = bandWords(stepsIn);
  const bandRects = mergeRuns(bandCls, rows, cols);
  const bandOrder = bandOf.map((b, id) => ({ ...b, id })).sort((a, b) => a.band - b.band || byDate(a.days.join(","), b.days.join(",")));
  const bands: RadarBands["bands"]["features"] = bandOrder.map((b) => ({
    type: "Feature",
    properties: { band: b.band, words: words[b.band], cells: b.cells, days: b.days },
    geometry: { type: "MultiPolygon", coordinates: bandRects.filter((d) => d.k === b.id).map(rect) },
  }));
  const gapRects = mergeRuns(gapCls, rows, cols);
  const gapOrder = gapOf.map((g, id) => ({ ...g, id })).sort((a, b) => byDate(a.kind, b.kind) || byDate(a.days.join(","), b.days.join(",")));
  const noCoverage: RadarBands["noCoverage"]["features"] = gapOrder.map((g) => ({
    type: "Feature",
    properties: { kind: g.kind, cells: g.cells, days: g.days },
    geometry: { type: "MultiPolygon", coordinates: gapRects.filter((d) => d.k === g.id).map(rect) },
  }));
  const edge = edgeFeatures(edgeLines((i) => bandCls[i]! >= 0, rows, cols, x, y));
  // Several days: the edges between the areas of different days of origin (whatever their bands).
  let dayEdge: Ring[] = [];
  if (stored.length > 1) {
    const dayIds = new Map<string, number>();
    const dayCls = new Int32Array(n).fill(-1);
    for (let i = 0; i < n; i++) {
      if (bandCls[i]! < 0) continue;
      const k = bandOf[bandCls[i]!]!.days.join(",");
      if (!dayIds.has(k)) dayIds.set(k, dayIds.size);
      dayCls[i] = dayIds.get(k)!;
    }
    dayEdge = betweenLines(dayCls, rows, cols, x, y);
  }
  return result(bands, edge, noCoverage, maxMm, dayEdge);
}

/** Every cell side between two cells of different classes, both drawn (class 0 or more), joined along each grid line. */
function betweenLines(cls: Int32Array, rows: number, cols: number, x: (c: number) => number, y: (r: number) => number): Ring[] {
  const at = (r: number, c: number) => cls[r * cols + c]!;
  const differ = (a: number, b: number) => a >= 0 && b >= 0 && a !== b;
  const lines: Ring[] = [];
  for (let b = 1; b < rows; b++) {
    for (let c = 0; c < cols; ) {
      if (!differ(at(b - 1, c), at(b, c))) {
        c++;
        continue;
      }
      let e = c;
      while (e + 1 < cols && differ(at(b - 1, e + 1), at(b, e + 1))) e++;
      lines.push([[x(c), y(b)], [x(e + 1), y(b)]]);
      c = e + 1;
    }
  }
  for (let k = 1; k < cols; k++) {
    for (let r = 0; r < rows; ) {
      if (!differ(at(r, k - 1), at(r, k))) {
        r++;
        continue;
      }
      let e = r;
      while (e + 1 < rows && differ(at(e + 1, k - 1), at(e + 1, k))) e++;
      lines.push([[x(k), y(r)], [x(k), y(e + 1)]]);
      r = e + 1;
    }
  }
  return lines;
}

// ---- The radar estimate at one spot (S0g, S2) ---------------------------------------------------------------------

/**
 * The grid cell that holds a point, by the server's rule (server/storm/routes.ts): row = floor((north − lat) / dlat
 * + 0.5) and col = floor((lon − west) / dlon + 0.5). Its index in the values, or null outside the grid ("not stored").
 */
export function radarCellIndex(grid: RadarGridInput, lat: number, lon: number): number | null {
  const { cols, rows, di, dj } = gridShape(grid);
  const r = Math.floor((grid.north - lat) / dj + 0.5);
  const c = Math.floor((lon - grid.west) / di + 0.5);
  return r >= 0 && r < rows && c >= 0 && c < cols ? r * cols + c : null;
}

/** One storm day's radar at a spot: an estimate with its band, or what the cell holds instead (radarValueKind), or "no_grid" (no grid stored for the day) or "outside" (outside the stored grid). */
export type RadarSpot = { kind: "estimate"; mm: number; band: 0 | 1 | 2 } | { kind: Exclude<RadarValueKind, "estimate"> | "no_grid" | "outside" };

export function radarSpot(grid: RadarGridInput | null, lat: number, lon: number, stepsIn: readonly number[] = RADAR_STEPS_IN): RadarSpot {
  if (!grid) return { kind: "no_grid" };
  const i = radarCellIndex(grid, lat, lon);
  if (i === null) return { kind: "outside" };
  const v = grid.values[i]!;
  const kind = radarValueKind(v);
  return kind === "estimate" ? { kind, mm: v, band: radarBand(v, stepsIn) } : { kind };
}

/** Whether a spot is unknown for its day (S2): −3, another value that is not an estimate, no grid stored, or outside the stored grid. */
export function radarSpotUnknown(spot: RadarSpot): boolean {
  return spot.kind === "no_coverage" || spot.kind === "other" || spot.kind === "no_grid" || spot.kind === "outside";
}

/** S2's unknown words for a day (decision 3): "No radar estimate for Wed Jul 9, 2025". The drawer's line adds the full stop. */
export function noRadarEstimateFor(dateIso: string): string {
  return `No radar estimate for ${dayLabel(dateIso)}`;
}

/**
 * The building drawer's radar line for one chosen storm day (S0g, S2):
 * - an estimate: the pinned "Radar hail estimate at this spot on {day}: {band}.";
 * - −1 or 0: "No radar hail estimate at this spot on {day}." (Proposed: the pinned "No radar hail estimate at this
 *   spot." with the day, since several days can be on);
 * - unknown (radarSpotUnknown): S2's "No radar estimate for {day}.".
 * The day is the storm day's label, "Wed Jul 9, 2025".
 */
export function radarSpotLine(dateIso: string, spot: RadarSpot, stepsIn: readonly number[] = RADAR_STEPS_IN): string {
  if (spot.kind === "estimate") {
    const w = bandWords(stepsIn)[spot.band];
    return `Radar hail estimate at this spot on ${dayLabel(dateIso)}: ${w.charAt(0).toLowerCase()}${w.slice(1)}.`;
  }
  if (spot.kind === "zero" || spot.kind === "no_estimate") return `No radar hail estimate at this spot on ${dayLabel(dateIso)}.`;
  return `${noRadarEstimateFor(dateIso)}.`;
}

// ---- The stored storm area (§5.3) ---------------------------------------------------------------------------------

export type Box = { west: number; south: number; east: number; north: number };
const asBox = (b: Box | readonly [number, number, number, number]): Box => (Array.isArray(b) ? { west: b[0], south: b[1], east: b[2], north: b[3] } : (b as Box));

/**
 * The stored storm area's edge and the hatched mask outside it (§5.3): outside the box nothing is stored, and a blank
 * would read like "no hail". One FeatureCollection: the outside as a polygon with the area as its hole (role
 * "outside"), and the area's edge as a line (role "edge").
 */
export function storedAreaMask(bounds: Box | readonly [number, number, number, number]) {
  const { west: w, south: s, east: e, north: n } = asBox(bounds);
  const world: Ring = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
  const hole: Ring = [[w, s], [w, n], [e, n], [e, s], [w, s]];
  return {
    type: "FeatureCollection" as const,
    features: [
      { type: "Feature" as const, properties: { role: "outside" as const }, geometry: { type: "Polygon" as const, coordinates: [world, hole] } },
      { type: "Feature" as const, properties: { role: "edge" as const }, geometry: { type: "LineString" as const, coordinates: [[w, s], [e, s], [e, n], [w, n], [w, s]] as Ring } },
    ],
  };
}

/** Whether any part of the view lies outside the stored storm area. */
export function viewLeavesStoredArea(view: Box | readonly [number, number, number, number], stored: Box | readonly [number, number, number, number]): boolean {
  const v = asBox(view);
  const a = asBox(stored);
  return v.west < a.west || v.east > a.east || v.south < a.south || v.north > a.north;
}

/** §5.3: the note while the view crosses the stored area's edge. */
export const OUTSIDE_STORED_AREA_NOTE = "Part of the view is outside the stored storm area: no storm data there, not “no hail”.";

// ---- Key entries (K4, K5, O9) -------------------------------------------------------------------------------------

export const STORM_KEY = {
  hail: "Hail report, from a spotter or the weather service",
  radar: "Radar estimate (not a hail report). Outside radar coverage: no estimate, not “no hail”",
  wind: "Wind report, from a spotter or the weather service",
  windUnknown: "Wind report, speed unknown",
  windMark: `Wind ${WIND_MARK_MPH} mph and over`,
  tornado: "Tornado report, from a spotter or the weather service",
  outsideStored: "Outside the stored storm area: no data, not “no hail”",
  outlook: "Storm outlook (a forecast, not a report)",
  warning: "Warning from the weather service (a warning, not a report)",
} as const;

// ---- The outlook (O17) --------------------------------------------------------------------------------------------

/**
 * "Wed Jul 9, 2025, 8:00 am" in Sioux Falls time. The year stays: an outlook can be shown long after its day (the
 * draft's archived sample), and a valid time without its year would read like a current forecast (R2).
 */
function localDayTime(instantIso: string): string {
  const p = localParts(instantIso);
  return `${dayLabel(p.date)}, ${p.time}`;
}

interface OutlookLayerInput {
  features: Array<{ properties?: { label?: string | null; words?: string | null; valid?: string | null; expires?: string | null; fill?: string | null; stroke?: string | null; dn?: number | null } | null; geometry: unknown }>;
}

/** The words of an outlook area whose risk words are missing (Proposed): never the bare SPC code, which can read like a hail size. */
export const OUTLOOK_AREA = "Outlook area";
/** The label's ending when either valid time is missing (Proposed; R1, R2: every value keeps its valid time, or says it is unknown). */
export const OUTLOOK_TIME_UNKNOWN = "forecast, valid time unknown";

/**
 * The outlook's categorical and hail areas (O17) as one FeatureCollection, each labelled as a forecast with its valid
 * time: "{words} (forecast, valid Wed Jul 9, 2025, 8:00 am to Thu Jul 10, 2025, 7:00 am)", or "{words} (forecast, valid time
 * unknown)" when either time is missing. The words are the outlook's own risk words (SPC LABEL2); with none, "Outlook
 * area", never the SPC code ("TSTM", or "0.05" on the hail layer). The layers are those of the pack's storms.json
 * `outlook.layers` (categorical, hail, wind, tornado); only the named ones are kept.
 */
/**
 * An outlook's class and valid time in words (O17, R2): "forecast, valid Wed Jul 9, 2025, 8:00 am to Thu Jul 10, 2025,
 * 7:00 am", or "forecast, valid time unknown" when either time is missing.
 */
export function outlookValid(p: { valid?: string | null; expires?: string | null }): string {
  return p.valid && p.expires ? `forecast, valid ${localDayTime(p.valid)} to ${localDayTime(p.expires)}` : OUTLOOK_TIME_UNKNOWN;
}

export function outlookFeatures(layers: Partial<Record<string, OutlookLayerInput>>, which: readonly string[] = ["categorical", "hail"]) {
  const features: Array<{ type: "Feature"; properties: { layer: string; label: string; fill: string | null; stroke: string | null; dn: number | null }; geometry: unknown }> = [];
  for (const name of which) {
    for (const f of layers[name]?.features ?? []) {
      const p = f.properties ?? {};
      const words = p.words?.trim() ? p.words : OUTLOOK_AREA;
      const valid = outlookValid(p);
      features.push({ type: "Feature", properties: { layer: name, label: `${words} (${valid})`, fill: p.fill ?? null, stroke: p.stroke ?? null, dn: p.dn ?? null }, geometry: f.geometry });
    }
  }
  return { type: "FeatureCollection" as const, features };
}
