/**
 * A storm day on the live map, from packed or served data (map toolbar, 2026-11-28; docs/plan/map-toolbar-spec.md
 * §2.1 O6 to O9, §3 K1, K4, K5, §5.1 S0b, S0c, §5.3; decision 9 (a)). Pure code: no I/O, no MapLibre, no DOM.
 *
 * Three storm classes are never mixed (R2): reports (preliminary, from a spotter or the weather service), radar
 * estimates (MRMS MESH) and forecasts (SPC outlooks). A missing value stays missing (R1): a hail report with no size
 * reads "size unknown", a wind report with no speed reads "speed unknown" and is still shown, an MRMS cell of −1 (no
 * estimate computed) is counted but never drawn and never read as "no hail", and −3 (outside radar coverage) is drawn
 * hatched. Outside the stored storm area nothing is stored, so the map hatches it and says so (§5.3).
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

/** The storm day an instant belongs to: a storm day runs from 12:00 UTC (about 6 am in Sioux Falls) to 12:00 UTC (S0). */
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
 * its true time). A storm day runs to about 7 am local time, so a report after midnight belongs to the day before but
 * came in on its own date.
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
 */
export function reportAria(r: StormPoint): string {
  return `${KIND_WORDS[r.kind]} report, ${reportSize(r)}, ${reportWhen(r)}. Open the report`;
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
  /** One feature per band that has cells, as a MultiPolygon of merged cells: properties {band: 0 | 1 | 2, words, cells}. */
  bands: { type: "FeatureCollection"; features: Array<{ type: "Feature"; properties: { band: 0 | 1 | 2; words: string; cells: number }; geometry: { type: "MultiPolygon"; coordinates: Ring[][] } }> };
  /** The outer edge of every cell above zero (the hail path's edge, drawn dashed), as a MultiLineString. */
  edge: { type: "FeatureCollection"; features: Array<{ type: "Feature"; properties: { role: "edge" }; geometry: { type: "MultiLineString"; coordinates: Ring[] } }> };
  /** Cells outside radar coverage (−3), merged: drawn hatched, never as no hail. */
  noCoverage: { type: "FeatureCollection"; features: Array<{ type: "Feature"; properties: { kind: "no_coverage"; cells: number }; geometry: { type: "MultiPolygon"; coordinates: Ring[][] } }> };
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
 * Bins a MESH grid into the three bands (O7): above zero and under STM-1, from STM-1 to under STM-2, and STM-2 and
 * larger. Adjacent cells of a band are merged into rectangles (runs along each row, joined down the rows where a run
 * repeats), so a band is a few polygons, not thousands of squares. Zeros and −1 cells are counted and not drawn; −3
 * cells come back separately, to be hatched. The steps are passed in (constants.md STM-1 and STM-2 by default).
 */
export function radarBandCells(grid: RadarGridInput, stepsIn: readonly number[] = RADAR_STEPS_IN): RadarBands {
  const { cols, rows, di, dj } = gridShape(grid);
  const [s1, s2] = [stepsIn[0]! * MM_PER_INCH, stepsIn[1]! * MM_PER_INCH];
  const counts: RadarBands["counts"] = { cells: rows * cols, bands: [0, 0, 0], zero: 0, noEstimate: 0, noCoverage: 0, other: 0 };
  let maxMm: number | null = null;
  // Class per cell: 0, 1, 2 the bands; 3 outside coverage; -1 not drawn.
  const cls = new Int8Array(rows * cols);
  for (let i = 0; i < rows * cols; i++) {
    const v = Number(grid.values[i]);
    let c = -1;
    if (v > 0) {
      c = v >= s2 ? 2 : v >= s1 ? 1 : 0;
      counts.bands[c as 0 | 1 | 2]++;
      maxMm = maxMm === null ? v : Math.max(maxMm, v);
    } else if (v === 0) counts.zero++;
    else if (v === -1) counts.noEstimate++;
    else if (v === -3) {
      c = 3;
      counts.noCoverage++;
    } else counts.other++;
    cls[i] = c;
  }

  // Cell edges in degrees: column c spans west + (c - 0.5)·di to west + (c + 0.5)·di; row r spans north - (r + 0.5)·dj to north - (r - 0.5)·dj.
  const x = (c: number) => round6(grid.west + (c - 0.5) * di);
  const y = (r: number) => round6(grid.north - (r - 0.5) * dj);
  const rect = (c0: number, c1: number, r0: number, r1: number): Ring[] => [[[x(c0), y(r1 + 1)], [x(c1 + 1), y(r1 + 1)], [x(c1 + 1), y(r0)], [x(c0), y(r0)], [x(c0), y(r1 + 1)]]];

  // Merge: runs of one class along each row; a run with the same class and columns as one in the row above extends it.
  type Rect = { k: number; c0: number; c1: number; r0: number; r1: number };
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

  const words = bandWords(stepsIn);
  const bands: RadarBands["bands"]["features"] = [];
  for (const b of [0, 1, 2] as const) {
    const polys = done.filter((d) => d.k === b).map((d) => rect(d.c0, d.c1, d.r0, d.r1));
    if (polys.length) bands.push({ type: "Feature", properties: { band: b, words: words[b], cells: counts.bands[b] }, geometry: { type: "MultiPolygon", coordinates: polys } });
  }
  const gaps = done.filter((d) => d.k === 3).map((d) => rect(d.c0, d.c1, d.r0, d.r1));
  const noCoverage: RadarBands["noCoverage"]["features"] = gaps.length
    ? [{ type: "Feature", properties: { kind: "no_coverage", cells: counts.noCoverage }, geometry: { type: "MultiPolygon", coordinates: gaps } }]
    : [];

  // The hail path's outer edge: every cell side between a cell above zero and one that is not, joined along each grid line.
  const above = (r: number, c: number) => r >= 0 && r < rows && c >= 0 && c < cols && cls[r * cols + c]! >= 0 && cls[r * cols + c]! <= 2;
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
  const edge: RadarBands["edge"]["features"] = lines.length ? [{ type: "Feature", properties: { role: "edge" }, geometry: { type: "MultiLineString", coordinates: lines } }] : [];

  return { bands: { type: "FeatureCollection", features: bands }, edge: { type: "FeatureCollection", features: edge }, noCoverage: { type: "FeatureCollection", features: noCoverage }, counts, maxMm };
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
