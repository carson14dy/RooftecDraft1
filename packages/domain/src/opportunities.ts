/**
 * Storm opportunity leads (Carson, 2026-11-29, decision register part G: "Automatic per storm day (Recommended)"). Pure
 * code: no I/O, no MapLibre, no DOM. The draft computes them in the page from the packed building index and storm days;
 * the server step computes the same rows from its stores with this module.
 *
 * The rule, for one storm day: every residential building of the index (the source's class) within 1 km of a hail
 * report of 1 in or more (STM-1), within 1 km of a wind report of 58 mph or more (STM-3), or whose radar cell holds a
 * hail estimate of 1 in or more (STM-1), becomes one opportunity lead for that day. Rules kept with it:
 * - Unknown is not zero: a hail report of unknown size and a wind report of unknown speed (UNK) never qualify by size,
 *   and they are never read as small either; they are named apart (`unknown`). A radar cell with no estimate (-1) or
 *   outside coverage (-3) never qualifies, and is never read as no hail.
 * - A Do-not-knock building makes no row: it is only counted (`leftOut.doNotKnock`), for Owner/Admin.
 * - A building with an open job makes no row: its job gets a storm-day note line instead (`leftOut.openJob`).
 * - One row per building per day (key "day:building"), whatever the reasons; computing again gives the same rows, and
 *   merging them into a store twice changes nothing (mergeOpportunities).
 * - An opportunity is a reason to look, never proof that any roof was damaged, never a Lead and never a contact: it
 *   holds a building point and its reasons only (no address, no owner, no phone or email). A person files it as a Lead.
 * - Report points are placed to about 1 km and are preliminary (spec §5.3); a radar cell is about 1 km across. So a
 *   report reason says how near it was placed ("placed within 0.5 km", the distance rounded up, or "less than 0.1 km
 *   away"), and a radar reason keeps W11's words.
 */

import { distanceMetres } from "./storm";

// The pure pieces the rule needs live here, so the server and the app run one copy (A42a-2): app/map/storm-day.ts imports the storm
// settings, the radar cell lookup and the words from this module. The great-circle distance is storm.ts's distanceMetres.
type Position = [number, number];
const distanceM = (a: Position, b: Position): number => distanceMetres({ lat: a[1], lon: a[0] }, { lat: b[1], lon: b[0] });

/** The building points of the index: ids are 0 to count - 1, positions are lng, lat interleaved. */
export interface OpportunityBuildingPoints {
  count: number;
  positions: Float64Array;
}

/** STM-1 and STM-2 (Carson, 2026-11-17): the hail shading steps, in inches. tests/unit/storm-day.test.ts checks them against constants.md. */
export const RADAR_STEPS_IN = [1, 2] as const;
/** STM-3 (Carson, 2026-11-17): wind of 58 mph and over carries the wind mark. It never hides a report (O9). */
export const WIND_MARK_MPH = 58;
export const MM_PER_INCH = 25.4;

/** One storm report: the named fields the rule reads (the app's StormPoint fits). */
export interface OpportunityReport {
  id: string;
  kind: "hail" | "wind" | "tornado";
  magnitude: number | null;
  lat: number;
  lon: number;
  /** Carried through for the caller's words; the rule never reads them. */
  time?: string;
  occurredAt?: string;
  fScale?: string | null;
  place?: string | null;
  county?: string | null;
  preliminary?: boolean;
  day?: string;
}

/** A MESH grid under either naming (the pack's or the server's). Values are millimetres, north-west cell first. */
export interface OpportunityRadarGrid {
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
  units?: string;
}

/** Grid sizes and steps under either naming. Throws on a grid whose values do not fill it. */
export function radarGridShape(grid: OpportunityRadarGrid) {
  const cols = grid.nx ?? grid.cols;
  const rows = grid.ny ?? grid.rows;
  const di = grid.dlon ?? grid.di;
  const dj = grid.dlat ?? grid.dj;
  if (grid.units !== undefined && grid.units !== "mm") throw new RangeError(`radar values in ${grid.units}: only mm is read`);
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || !(di! > 0) || !(dj! > 0)) throw new RangeError("the radar grid has no size or step");
  if (grid.values.length !== cols! * rows!) throw new RangeError(`the radar grid has ${grid.values.length} values for ${cols} × ${rows} cells`);
  return { cols: cols!, rows: rows!, di: di!, dj: dj! };
}

/**
 * What one MESH value is (§5.3, MX §5 rule 2, invariant 6):
 * - "estimate": above zero, an estimate in mm;
 * - "zero": 0, an estimate of no hail; counted, not drawn;
 * - "no_estimate": -1, no estimate computed there. Counted, not drawn, never read as "no hail" and never as a gap in coverage;
 * - "no_coverage": -3, outside radar coverage. Unknown: drawn hatched;
 * - "other": anything else, a value that is not a number included. Unknown, never read as zero.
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

/**
 * The grid cell that holds a point, by the server's rule (server/storm/routes.ts): row = floor((north - lat) / dlat + 0.5) and
 * col = floor((lon - west) / dlon + 0.5). Its index in the values, or null outside the grid ("not stored").
 */
export function radarCellIndex(grid: OpportunityRadarGrid, lat: number, lon: number): number | null {
  const { cols, rows, di, dj } = radarGridShape(grid);
  const r = Math.floor((grid.north - lat) / dj + 0.5);
  const c = Math.floor((lon - grid.west) / di + 0.5);
  return r >= 0 && r < rows && c >= 0 && c < cols ? r * cols + c : null;
}

type RadarSpotResult = { kind: "estimate"; mm: number; band: 0 | 1 | 2 } | { kind: "other" };

/** The radar estimate at a point by the server's cell rule: an estimate (above zero) or anything else, which is never a hail size. */
function radarSpot(grid: OpportunityRadarGrid, lat: number, lon: number): RadarSpotResult {
  const i = radarCellIndex(grid, lat, lon);
  if (i === null) return { kind: "other" };
  const v = grid.values[i]!;
  return radarValueKind(v) === "estimate" ? { kind: "estimate", mm: v, band: radarBand(v) } : { kind: "other" };
}

/** A step in inches as the pinned band and tile words print it: "1", "2", "1.75". */
export function inches(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/** A reported hail size in inches, to two places as the app's other storm words print it: "1.75", "1.50", "1.00". */
export function reportedInches(n: number): string {
  return n.toFixed(2);
}

/** The band words for the steps: with STM-1 and STM-2, "Under 1 in", "1 in to under 2 in", "2 in and larger" (pinned MAP_HAIL). */
export function bandWords(stepsIn: readonly [number, number] | readonly number[] = RADAR_STEPS_IN): [string, string, string] {
  const [a, b] = stepsIn as [number, number];
  return [`Under ${inches(a)} in`, `${inches(a)} in to under ${inches(b)} in`, `${inches(b)} in and larger`];
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function utcDate(dateIso: string): Date {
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

/** The opportunity rule: Carson's numbers of 2026-11-29 (part G). The sizes are STM-1 and STM-3 of constants.md. */
export interface OpportunityRule {
  /** The distance from a report, in km (part G: 1 km). */
  km: number;
  /** The smallest reported hail, in inches (STM-1: 1 in). */
  hailMinIn: number;
  /** The smallest reported wind, in mph (STM-3: 58 mph). */
  windMinMph: number;
  /** The smallest radar hail estimate, in inches (STM-1: 1 in). */
  radarMinIn: number;
}

export const OPPORTUNITY_RULE: OpportunityRule = Object.freeze({ km: 1, hailMinIn: RADAR_STEPS_IN[0], windMinMph: WIND_MARK_MPH, radarMinIn: RADAR_STEPS_IN[0] });

/** Why a building is an opportunity lead on a day. */
export type OpportunityReason =
  | { kind: "hail"; reportId: string; inches: number; distanceM: number }
  | { kind: "wind"; reportId: string; mph: number; distanceM: number }
  | { kind: "radar"; mm: number; band: 0 | 1 | 2 };

export interface StormOpportunity {
  /** "YYYY-MM-DD:building": one row per building per day. */
  key: string;
  day: string;
  /** The building's id in the index (its place in buildings.bin). */
  building: number;
  at: Position;
  /** The nearest qualifying hail report, the nearest qualifying wind report, and the radar estimate, as they apply. */
  reasons: OpportunityReason[];
  /** The distance to the nearest qualifying report, in metres; null when only the radar estimate applies. */
  nearestM: number | null;
  /** The closed jobs on this building (a past customer), when the caller names them. */
  pastJobs?: string[];
}

/** A building with an open job that met the rule on the day: no row, a storm-day note on each job instead. */
export interface OpenJobNote {
  building: number;
  jobs: string[];
  day: string;
  reasons: OpportunityReason[];
}

export interface StormOpportunityDay {
  day: string;
  rule: OpportunityRule;
  /** The rows, reports nearest first, then the radar-only rows by estimate, highest first, then by building. */
  rows: StormOpportunity[];
  /** Rows per reason (a row with several reasons counts under each), and the total of rows. */
  counts: { hail: number; wind: number; radar: number; total: number };
  leftOut: { doNotKnock: number; openJob: OpenJobNote[] };
  /** Reports whose size or speed is unknown: never used by size, named apart. */
  unknown: { hail: OpportunityReport[]; wind: OpportunityReport[] };
  /** The reports that qualified by size (the groups of the list). */
  reports: { hail: OpportunityReport[]; wind: OpportunityReport[] };
  /** Whether the day has a radar grid that could be read. */
  radarStored: boolean;
}

export interface OpportunityInput {
  day: string;
  index: OpportunityBuildingPoints;
  reports: readonly OpportunityReport[];
  radar: OpportunityRadarGrid | null;
  rule?: OpportunityRule;
  /** True for a building whose door result is Do not knock (permanent). */
  doNotKnock?: (building: number) => boolean;
  /** The open jobs on a building, or none. */
  openJobs?: (building: number) => readonly string[] | null | undefined;
  /** The closed jobs on a building (a past customer), or none. */
  pastJobs?: (building: number) => readonly string[] | null | undefined;
}

const sizeKnown = (r: OpportunityReport) => r.magnitude !== null && r.magnitude !== undefined && Number.isFinite(r.magnitude);

/** The reports that can qualify by size, and the ones whose size or speed is unknown (never used, never dropped as small). */
export function qualifyingReports(reports: readonly OpportunityReport[], rule: OpportunityRule = OPPORTUNITY_RULE) {
  const hail = reports.filter((r) => r.kind === "hail" && sizeKnown(r) && (r.magnitude as number) >= rule.hailMinIn - 1e-9);
  const wind = reports.filter((r) => r.kind === "wind" && sizeKnown(r) && (r.magnitude as number) >= rule.windMinMph - 1e-9);
  const unknown = { hail: reports.filter((r) => r.kind === "hail" && !sizeKnown(r)), wind: reports.filter((r) => r.kind === "wind" && !sizeKnown(r)) };
  return { hail, wind, unknown };
}

/** Every opportunity lead of one storm day, by the rule (see the module's note). */
export function stormOpportunities(input: OpportunityInput): StormOpportunityDay {
  const rule = input.rule ?? OPPORTUNITY_RULE;
  const { index, day } = input;
  const q = qualifyingReports(input.reports, rule);
  const m = rule.km * 1000;
  const box = (r: OpportunityReport) => {
    const dLat = (m / 111_000) * 1.01;
    const dLon = dLat / Math.max(0.1, Math.cos((r.lat * Math.PI) / 180));
    return { r, w: r.lon - dLon, e: r.lon + dLon, s: r.lat - dLat, n: r.lat + dLat };
  };
  const hailBoxes = q.hail.map(box);
  const windBoxes = q.wind.map(box);
  const radarMinMm = rule.radarMinIn * MM_PER_INCH - 1e-6;
  const rows: StormOpportunity[] = [];
  const openJob: OpenJobNote[] = [];
  let doNotKnock = 0;
  const nearest = (boxes: ReturnType<typeof box>[], at: Position) => {
    let best: { r: OpportunityReport; d: number } | null = null;
    for (const b of boxes) {
      if (at[0] < b.w || at[0] > b.e || at[1] < b.s || at[1] > b.n) continue;
      const d = distanceM(at, [b.r.lon, b.r.lat]);
      if (d <= m && (!best || d < best.d || (d === best.d && b.r.id < best.r.id))) best = { r: b.r, d };
    }
    return best;
  };
  const p = index.positions;
  for (let i = 0; i < index.count; i++) {
    const at: Position = [p[2 * i]!, p[2 * i + 1]!];
    const reasons: OpportunityReason[] = [];
    const h = hailBoxes.length ? nearest(hailBoxes, at) : null;
    if (h) reasons.push({ kind: "hail", reportId: h.r.id, inches: h.r.magnitude as number, distanceM: h.d });
    const w = windBoxes.length ? nearest(windBoxes, at) : null;
    if (w) reasons.push({ kind: "wind", reportId: w.r.id, mph: w.r.magnitude as number, distanceM: w.d });
    if (input.radar) {
      const s = radarSpot(input.radar, at[1], at[0]);
      if (s.kind === "estimate" && s.mm >= radarMinMm) reasons.push({ kind: "radar", mm: s.mm, band: s.band });
    }
    if (!reasons.length) continue;
    if (input.doNotKnock?.(i)) {
      doNotKnock++;
      continue;
    }
    const open = input.openJobs?.(i);
    if (open && open.length) {
      openJob.push({ building: i, jobs: [...open], day, reasons });
      continue;
    }
    const dists = reasons.flatMap((r) => (r.kind === "radar" ? [] : [r.distanceM]));
    const past = input.pastJobs?.(i);
    rows.push({ key: `${day}:${i}`, day, building: i, at, reasons, nearestM: dists.length ? Math.min(...dists) : null, ...(past && past.length ? { pastJobs: [...past] } : {}) });
  }
  const radarMm = (o: StormOpportunity) => o.reasons.find((r): r is Extract<OpportunityReason, { kind: "radar" }> => r.kind === "radar")?.mm ?? 0;
  rows.sort((a, b) => {
    if (a.nearestM !== null && b.nearestM !== null) return a.nearestM - b.nearestM || a.building - b.building;
    if (a.nearestM !== null) return -1;
    if (b.nearestM !== null) return 1;
    return radarMm(b) - radarMm(a) || a.building - b.building;
  });
  const counts = { hail: 0, wind: 0, radar: 0, total: rows.length };
  for (const o of rows) for (const r of o.reasons) counts[r.kind]++;
  return { day, rule, rows, counts, leftOut: { doNotKnock, openJob }, unknown: q.unknown, reports: { hail: q.hail, wind: q.wind }, radarStored: Boolean(input.radar) };
}

/**
 * Merges a day's rows into a store keyed by "day:building", replacing the whole day: a row already there keeps its
 * place and takes the new reasons, so computing a day again never adds a second row; a row of that day that no longer
 * qualifies (its building is now Do not knock, or has an open job) is removed, unless `keep` says it stays (a row a
 * person has filed, which the server keeps by its filed state). Returns how many rows were new and how many went.
 */
export function mergeOpportunities(
  store: Map<string, StormOpportunity>,
  day: { day: string; rows: readonly StormOpportunity[] },
  opts: { keep?: (key: string) => boolean } = {},
): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  const fresh = new Set(day.rows.map((r) => r.key));
  for (const k of [...store.keys()]) {
    if (!k.startsWith(`${day.day}:`) || fresh.has(k) || opts.keep?.(k)) continue;
    store.delete(k);
    removed++;
  }
  for (const r of day.rows) {
    if (!store.has(r.key)) added++;
    store.set(r.key, r);
  }
  return { added, removed };
}

/**
 * One group of a day's opportunity leads for the list (UX review 5, 2026-11-29): the buildings within the rule's
 * distance of one qualifying report, or under one radar hail band. A building can be in more than one group. Rows are
 * nearest the report first (radar: highest estimate first), then by building.
 */
export interface OpportunityGroup {
  id: string;
  kind: "hail" | "wind" | "radar";
  /** The report, for a report group. */
  report: OpportunityReport | null;
  /** The radar band, for a radar group (0: under 1 in is never one; 1: 1 in to under 2 in; 2: 2 in or more). */
  band: 0 | 1 | 2 | null;
  /** Each row with its distance to the group's report in metres (null for a radar group). */
  items: Array<{ o: StormOpportunity; m: number | null }>;
  /** The rows' bounds: [west, south, east, north]. */
  box: [number, number, number, number];
}

/** A day's opportunity leads in groups: one per qualifying hail or wind report with buildings near it, then the radar bands. */
export function groupOpportunities(d: StormOpportunityDay): OpportunityGroup[] {
  const m = d.rule.km * 1000;
  const boxOf = (items: OpportunityGroup["items"]): OpportunityGroup["box"] => {
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const { o } of items) {
      w = Math.min(w, o.at[0]);
      e = Math.max(e, o.at[0]);
      s = Math.min(s, o.at[1]);
      n = Math.max(n, o.at[1]);
    }
    return [w, s, e, n];
  };
  const out: OpportunityGroup[] = [];
  const reports = [...d.reports.hail, ...d.reports.wind];
  const reportGroups: OpportunityGroup[] = [];
  for (const r of reports) {
    const items: OpportunityGroup["items"] = [];
    for (const o of d.rows) {
      if (!o.reasons.some((x) => x.kind === r.kind)) continue;
      const dist = distanceM(o.at, [r.lon, r.lat]);
      if (dist <= m) items.push({ o, m: dist });
    }
    if (!items.length) continue;
    items.sort((a, b) => (a.m as number) - (b.m as number) || a.o.building - b.o.building);
    reportGroups.push({ id: `${r.kind}:${r.id}`, kind: r.kind as "hail" | "wind", report: r, band: null, items, box: boxOf(items) });
  }
  reportGroups.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "hail" ? -1 : 1) || (b.report!.magnitude as number) - (a.report!.magnitude as number) || b.items.length - a.items.length || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  out.push(...reportGroups);
  for (const band of [2, 1] as const) {
    const items: OpportunityGroup["items"] = [];
    for (const o of d.rows) {
      const x = o.reasons.find((y): y is Extract<OpportunityReason, { kind: "radar" }> => y.kind === "radar");
      if (x && x.band === band) items.push({ o, m: null });
    }
    if (!items.length) continue;
    const mm = (o: StormOpportunity) => o.reasons.find((y): y is Extract<OpportunityReason, { kind: "radar" }> => y.kind === "radar")!.mm;
    items.sort((a, b) => mm(b.o) - mm(a.o) || a.o.building - b.o.building);
    out.push({ id: `radar:${band}`, kind: "radar", report: null, band, items, box: boxOf(items) });
  }
  return out;
}

/** Whether a point is inside bounds [west, south, east, north]. */
export const inBounds = (at: Position, b: readonly [number, number, number, number]) => at[0] >= b[0] && at[0] <= b[2] && at[1] >= b[1] && at[1] <= b[3];

// ---- Words ------------------------------------------------------------------------------------------------------

/** The pinned caution (REPORT_CAUTION's last sentence; draft/storm-tools.ts CAUTION). */
export const OPPORTUNITY_CAUTION = "A reason to look, not proof that any roof was damaged.";
/** Where the points come from, and what they can say (precision, check problem 11). Proposed. */
export const OPPORTUNITY_PRECISION =
  "Report points are placed to about 1 km and are preliminary; a radar cell is about 1 km across. So each line says how near the building is to where a report was placed, or that radar-estimated hail is likely near here on this date.";
/** What an opportunity is (part G). Proposed words. */
export const OPPORTUNITY_WHAT = "An opportunity for a lead, not a lead yet. Nobody is contacted: no phone, email or name comes from a public source, and nothing is sent.";
/** The index holds no address (022_building_index.sql). */
export const OPPORTUNITY_NO_ADDRESS = "Address not known: a building from the public index (residential is the source's class).";

/**
 * A distance in km from a building to where a report was placed, never stated as zero and never shorter than it is:
 * "less than 0.1 km" under 100 m, else rounded up to the next 0.1 km ("0.5 km" for 449 m), so "within" is true.
 */
export function kmWords(metres: number): string {
  return metres < 100 ? "less than 0.1 km" : `${(Math.ceil(Math.round(metres) / 100) / 10).toFixed(1)} km`;
}

/** "within 0.5 km" or "less than 0.1 km away": how near a building is to where a report was placed (one phrase). */
export const distanceWords = (m: number) => (m < 100 ? "less than 0.1 km away" : `within ${kmWords(m)}`);

/** One reason in words (Proposed): a report reason says how near it was placed; the radar one keeps W11's words. */
export function reasonWords(r: OpportunityReason): string {
  if (r.kind === "hail") return `a hail report of ${reportedInches(r.inches)} in placed ${distanceWords(r.distanceM)}`;
  if (r.kind === "wind") return `a wind report of ${Math.round(r.mph)} mph placed ${distanceWords(r.distanceM)}`;
  const w = bandWords()[r.band];
  return `radar-estimated hail likely near here on this date (${w.charAt(0).toLowerCase()}${w.slice(1)})`;
}

/** The reason's short name for the list (part G's three reasons). */
export function reasonName(r: OpportunityReason): string {
  return r.kind === "hail" ? "Near a hail report" : r.kind === "wind" ? "Near a wind report" : "Radar hail band";
}

/** One reason on a row, naming it once: "Near a hail report of 1.75 in: placed within 0.5 km". */
export function reasonLine(r: OpportunityReason): string {
  if (r.kind === "hail") return `Near a hail report of ${reportedInches(r.inches)} in: placed ${distanceWords(r.distanceM)}`;
  if (r.kind === "wind") return `Near a wind report of ${Math.round(r.mph)} mph: placed ${distanceWords(r.distanceM)}`;
  return `${reasonName(r)}: ${reasonWords(r)}`;
}

/** "Near a hail report of 1.75 in: placed within 0.5 km; Radar hail band: …" */
export function opportunityLine(o: Pick<StormOpportunity, "reasons">): string {
  return o.reasons.map(reasonLine).join("; ");
}

const n = (x: number) => Number(x).toLocaleString("en-US");
const plural = (x: number, one: string, many = one + "s") => `${n(x)} ${x === 1 ? one : many}`;

/** The day's count line (Proposed): "Wed Jul 9, 2025: 2,140 opportunity leads (…)", or without the day under its heading. */
export function dayCountLine(d: StormOpportunityDay, opts: { day?: boolean } = {}): string {
  const rule = d.rule;
  const bits = [
    `${n(d.counts.hail)} within ${rule.km} km of a hail report of ${rule.hailMinIn} in or more`,
    `${n(d.counts.wind)} within ${rule.km} km of a wind report of ${rule.windMinMph} mph or more`,
    d.radarStored ? `${n(d.counts.radar)} under radar hail of ${rule.radarMinIn} in or more` : "no radar estimate stored for this day",
  ];
  // A building can meet more than one rule, so the parts can add up to more than the total (UX review 14): say so.
  if (d.counts.hail + d.counts.wind + d.counts.radar > d.counts.total) bits.push("a building can meet more than one");
  const what = `${plural(d.counts.total, "opportunity lead")} among the residential buildings of the public index (${bits.join("; ")}).`;
  return opts.day === false ? what.charAt(0).toUpperCase() + what.slice(1) : `${dayLabel(d.day)}: ${what}`;
}

/** A group's heading (Proposed): "Hail report of 1.75 in, 3 SW Sioux Falls, 5:44 pm: 212 buildings within 1 km". */
export function groupTitle(g: OpportunityGroup, place: (r: OpportunityReport) => string, rule: OpportunityRule = OPPORTUNITY_RULE): string {
  const n2 = plural(g.items.length, "building");
  if (g.kind === "radar") return `Radar hail band, ${bandWords()[g.band ?? 1]!.charAt(0).toLowerCase()}${bandWords()[g.band ?? 1]!.slice(1)}: ${n2}`;
  const r = g.report!;
  const size = g.kind === "hail" ? `${reportedInches(r.magnitude as number)} in` : `${Math.round(r.magnitude as number)} mph`;
  return `${g.kind === "hail" ? "Hail" : "Wind"} report of ${size}, ${place(r)}: ${n2} within ${rule.km} km`;
}

/** The left-out lines (Proposed). The Do-not-knock count is for Owner/Admin only (check problem 8). */
export function leftOutLines(d: StormOpportunityDay, opts: { owner: boolean }): string[] {
  const out: string[] = [];
  if (d.leftOut.openJob.length) {
    const jobs = [...new Set(d.leftOut.openJob.flatMap((x) => x.jobs))].sort();
    out.push(`Left out: ${plural(d.leftOut.openJob.length, "building")} with an open job (${jobs.join(", ")}). A storm-day note is on the job instead.`);
  }
  if (opts.owner) out.push(`Left out: ${plural(d.leftOut.doNotKnock, "Do not knock building")}.`);
  return out;
}

/** The unknown-size note (unknown is not zero), naming each report it leaves out; empty when there is none. */
export function unknownLines(d: StormOpportunityDay, place: (r: OpportunityReport) => string): string[] {
  const out: string[] = [];
  const name = (rs: OpportunityReport[]) => rs.map(place).join("; ");
  if (d.unknown.hail.length)
    out.push(`${plural(d.unknown.hail.length, "hail report")} of unknown size (${name(d.unknown.hail)}) ${d.unknown.hail.length === 1 ? "is" : "are"} not used: an unknown size is never counted as ${d.rule.hailMinIn} in or more, and never read as small.`);
  if (d.unknown.wind.length)
    out.push(`${plural(d.unknown.wind.length, "wind report")} of unknown speed (${name(d.unknown.wind)}) ${d.unknown.wind.length === 1 ? "is" : "are"} not used: an unknown speed is never counted as ${d.rule.windMinMph} mph or more, and never read as low.`);
  return out;
}

/** The storm-day note line on a job whose building met the rule (Proposed): no opportunity row is made for it. */
export function jobStormNote(note: Pick<OpenJobNote, "day" | "reasons">): string {
  return `Storm on ${dayLabel(note.day)} near here: ${note.reasons.map(reasonWords).join("; ")}. Not an opportunity lead: this house has an open job.`;
}
