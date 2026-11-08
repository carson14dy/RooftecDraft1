/**
 * Storm data (MX3, plan §15 as confirmed by Carson on 2026-11-08; docs/plan/map-storm-expansion.md).
 *
 * Three kinds of evidence, never mixed (W11):
 *  - reported: a spotter or NWS report (SPC), preliminary until NCEI publishes;
 *  - radar_estimated: an NOAA MRMS MESH grid value, "radar-estimated hail likely near here on this date" once it has a
 *    size bin (WX-1), and only "above zero" until then;
 *  - forecast: an SPC outlook or an NWS warning.
 * A missing value stays missing: MRMS −1 is "no MESH", −3 is "no coverage", and neither is ever read as "no hail".
 * Pure code: no I/O. The GRIB2 file reader is server-side (server/storm/grib2.ts).
 */
import { known, type Maybe, unknown } from "./unknown";

export type StormKind = "hail" | "wind" | "tornado";
export type StormEvidence = "reported" | "radar_estimated" | "forecast";

export const STORM_CREDIT = "Source: NOAA/NWS Storm Prediction Center; NOAA MRMS. Not endorsed by NOAA.";
export const RADAR_HAIL_WORDS = "radar-estimated hail likely near here on this date";
/**
 * While the hail-size bins (WX-1) are unset, a radar value can only be said to be above zero. MESH gives small values in
 * many ordinary storms (on the real 2025 grids, one Sioux Falls house had 12 storm days above zero, only one of them
 * over 1 in), so W11's "hail likely" goes with a bin, never with a bare "above zero" (MX2, found on real data).
 */
export const RADAR_UNBINNED_WORDS = "radar estimate above zero: any size, even a trace";
export const RADAR_UNBINNED_NOTE =
  "Until the hail-size bins are set (WX-1), a trace estimate and a large one read the same here. Neither is a hail report.";

/** The words for a radar value: W11's words once the bins are set, otherwise only "above zero". */
export function radarWords(edgesInches: readonly number[] | null): { words: string; binned: boolean; note: string | null } {
  return edgesInches && edgesInches.length > 0
    ? { words: RADAR_HAIL_WORDS, binned: true, note: null }
    : { words: RADAR_UNBINNED_WORDS, binned: false, note: RADAR_UNBINNED_NOTE };
}
/** W11: the radar estimate never says a roof was hit, and no screen may say it either. */
export const NEVER_SAY = ["this roof was hit", "confirmed hail", "hail damage confirmed"] as const;

/** One storm report, as Rooftec stores it: named fields only (no comments or narratives, which can name people). */
export interface StormReport {
  /** Stable within its source: the same row read twice gives the same key. */
  sourceKey: string;
  source: "spc_daily" | "spc_database";
  kind: StormKind;
  evidence: "reported";
  /** UTC instant of the report. */
  occurredAt: string;
  /** Hail in inches; wind in mph; null when the source says UNK. Tornado strength is in fScale. */
  magnitude: number | null;
  unit: "in" | "mph" | null;
  fScale: string | null;
  lat: number;
  lon: number;
  endLat: number | null;
  endLon: number | null;
  /** The place words the source gives (e.g. "4 WSW Sioux Falls"); the daily files only. */
  place: string | null;
  county: string | null;
  state: string | null;
  /** The NWS office that logged it (the "(FSD)" at the end of SPC comments); nothing else from the comment is kept. */
  office: string | null;
  /** SPC daily files are preliminary; the database years NCEI has published are not. */
  preliminary: boolean;
}

export class StormParseError extends Error {}

const num = (text: string | undefined): number | null => {
  if (text === undefined) return null;
  const t = text.trim();
  if (t === "" || /^unk$/i.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/**
 * An SPC daily report file (`YYMMDD_rpts_{hail,wind,torn}.csv`, raw or filtered). One file covers 1200 UTC on its
 * day to 1159 UTC the next day, so a time before 1200 belongs to the next UTC day. Hail size is in 1/100 inch, wind
 * in mph, tornadoes in F/EF-scale; "UNK" stays unknown. The comment can hold commas: everything after the eighth
 * field is the comment, of which only the trailing office code is kept.
 */
export function parseSpcDaily(kind: StormKind, fileDay: string, text: string): StormReport[] {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fileDay);
  if (!day) throw new StormParseError(`file day must be YYYY-MM-DD, not ${fileDay}`);
  const start = Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]));
  const out: StormReport[] = [];
  const seen = new Map<string, number>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || /^time,/i.test(line)) continue;
    const parts = line.split(",");
    if (parts.length < 7) throw new StormParseError(`short SPC row: ${line.slice(0, 80)}`);
    const [hhmm, size, place, county, state, latText, lonText] = parts;
    const comment = parts.slice(7).join(",");
    if (!/^\d{4}$/.test(hhmm ?? "")) throw new StormParseError(`bad SPC time: ${hhmm}`);
    const hh = Number(hhmm!.slice(0, 2));
    const mm = Number(hhmm!.slice(2));
    if (hh > 23 || mm > 59) throw new StormParseError(`bad SPC time: ${hhmm}`);
    const lat = num(latText);
    const lon = num(lonText);
    if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new StormParseError(`bad SPC position: ${line.slice(0, 80)}`);
    const when = start + (hh < 12 ? 86_400_000 : 0) + hh * 3_600_000 + mm * 60_000;
    const occurredAt = new Date(when).toISOString();
    const magnitudeRaw = kind === "tornado" ? null : num(size);
    const magnitude = kind === "hail" && magnitudeRaw !== null ? magnitudeRaw / 100 : magnitudeRaw;
    const fScale = kind === "tornado" ? (size?.trim() && !/^unk$/i.test(size.trim()) ? size.trim().toUpperCase() : null) : null;
    const office = /\(([A-Z]{3})\)\s*$/.exec(comment)?.[1] ?? null;
    const base = `spc_daily:${kind}:${occurredAt}:${lat}:${lon}:${size?.trim() ?? ""}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    out.push({
      sourceKey: n === 1 ? base : `${base}#${n}`,
      source: "spc_daily",
      kind,
      evidence: "reported",
      occurredAt,
      magnitude,
      unit: kind === "hail" ? "in" : kind === "wind" ? "mph" : null,
      fScale,
      lat,
      lon,
      endLat: null,
      endLon: null,
      place: place?.trim() || null,
      county: county?.trim() || null,
      state: state?.trim() || null,
      office,
      preliminary: true,
    });
  }
  return out;
}

/**
 * The SPC severe weather database (`/wcm/data/{YYYY}_{hail,wind,torn}.csv`, 1950/1955 onward). Columns are read by
 * name from the header: om, yr, mo, dy, time (HH:MM:SS), tz, st, mag, slat, slon, elat, elon. tz 3 is CST (UTC−6
 * all year); a row in any other time zone is refused rather than guessed. Hail mag is inches, wind mag knots
 * (stored as mph), tornado mag the F/EF number (−9 unknown).
 */
export function parseSpcDatabase(kind: StormKind, text: string): StormReport[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  const header = lines.shift()?.split(",").map((h) => h.trim().toLowerCase());
  if (!header) return [];
  const col = (name: string) => {
    const i = header.indexOf(name);
    if (i < 0) throw new StormParseError(`SPC database file has no ${name} column`);
    return i;
  };
  const [iOm, iYr, iMo, iDy, iTime, iTz, iSt, iMag, iSlat, iSlon, iElat, iElon] = ["om", "yr", "mo", "dy", "time", "tz", "st", "mag", "slat", "slon", "elat", "elon"].map(col) as number[];
  const out: StormReport[] = [];
  for (const line of lines) {
    const f = line.split(",");
    const tz = Number(f[iTz!]);
    if (tz !== 3) throw new StormParseError(`SPC database row in time zone ${f[iTz!]}, not CST (3): ${line.slice(0, 60)}`);
    const [h, m] = (f[iTime!] ?? "").split(":").map(Number);
    const yr = Number(f[iYr!]);
    const mo = Number(f[iMo!]);
    const dy = Number(f[iDy!]);
    if (![yr, mo, dy, h, m].every((v) => Number.isInteger(v))) throw new StormParseError(`bad SPC database date: ${line.slice(0, 60)}`);
    const occurredAt = new Date(Date.UTC(yr, mo - 1, dy, h! + 6, m!)).toISOString();
    const lat = num(f[iSlat!]);
    const lon = num(f[iSlon!]);
    if (lat === null || lon === null || lat === 0 || lon === 0) continue; // the database marks unknown positions 0
    const endLat = num(f[iElat!]);
    const endLon = num(f[iElon!]);
    const mag = num(f[iMag!]);
    const fScale = kind === "tornado" ? (mag === null || mag < 0 ? null : `F${mag}`) : null;
    out.push({
      sourceKey: `spc_database:${kind}:${yr}:${f[iOm!]?.trim()}`,
      source: "spc_database",
      kind,
      evidence: "reported",
      occurredAt,
      magnitude: kind === "tornado" ? null : kind === "wind" && mag !== null ? Math.round(mag * 1.15078) : mag,
      unit: kind === "hail" ? "in" : kind === "wind" ? "mph" : null,
      fScale,
      lat,
      lon,
      endLat: endLat && endLon ? endLat : null,
      endLon: endLat && endLon ? endLon : null,
      place: null,
      county: null,
      state: f[iSt!]?.trim() || null,
      office: null,
      preliminary: false,
    });
  }
  return out;
}

/** One MRMS MESH cell value in millimetres, read as Rooftec shows it. */
export type MeshCell =
  | { status: "no_mesh" }
  | { status: "no_coverage" }
  | { status: "estimate"; mm: number; inches: number };

/** MRMS codes: −1 no MESH (missing), −3 no radar coverage. Zero is a real estimate of no hail; −1 and −3 are not. */
export function meshCell(mm: number): MeshCell {
  if (mm === -3) return { status: "no_coverage" };
  if (mm < 0 || !Number.isFinite(mm)) return { status: "no_mesh" };
  return { status: "estimate", mm, inches: Math.round((mm / 25.4) * 100) / 100 };
}

/**
 * Coarse hail-size bins for radar estimates (W11: MESH cannot separate 1.00 from 1.25 inches). The edges come from
 * the constants page; while they are unset no bin is drawn, and the estimate shows only as "radar-estimated hail".
 */
export function meshBin(cell: MeshCell, edgesInches: readonly number[] | null): Maybe<string> {
  if (cell.status === "no_coverage") return unknown("no radar coverage here (MRMS −3)");
  if (cell.status === "no_mesh") return unknown("no radar estimate here (MRMS −1)");
  if (!edgesInches || edgesInches.length === 0) return unknown("hail-size bins are not set (WX-1)");
  if (cell.inches < edgesInches[0]!) return known(`under ${edgesInches[0]} in`);
  for (let i = 1; i < edgesInches.length; i++) {
    if (cell.inches < edgesInches[i]!) return known(`${edgesInches[i - 1]} to ${edgesInches[i]} in`);
  }
  return known(`${edgesInches[edgesInches.length - 1]} in or more`);
}

/** A report's size in words, as reported: spotters measure, so the reported size is shown as given. */
export function reportWords(r: Pick<StormReport, "kind" | "magnitude" | "fScale">): string {
  if (r.kind === "hail") return r.magnitude === null ? "Hail, size not reported" : `Hail ${r.magnitude.toFixed(2)} in reported`;
  if (r.kind === "wind") return r.magnitude === null ? "Wind, speed not reported" : `Wind ${r.magnitude} mph reported`;
  return r.fScale ? `Tornado ${r.fScale} reported` : "Tornado reported, strength not rated";
}

/** Great-circle distance in metres (haversine), for "reports within N km of this property". */
export function distanceMetres(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6_371_008.8;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** The day an MRMS daily-maximum file describes: its valid time is the end of a 24-hour window, not the hail time. */
export function meshWindow(validAt: string): { from: string; to: string } {
  const end = new Date(validAt);
  if (Number.isNaN(end.getTime())) throw new StormParseError(`bad valid time ${validAt}`);
  return { from: new Date(end.getTime() - 86_400_000).toISOString(), to: end.toISOString() };
}

export const MESH_ARCHIVE_START = "2020-10-14";
export const MESH_GAP_WORDS =
  "No public radar hail grids exist for 2012 to October 2020; reports cover those years, radar estimates do not.";

/** Coverage flags carried with every estimate inside their windows (plan §15: the KFSD outage). */
export const RADAR_OUTAGES: ReadonlyArray<{ radar: string; from: string; to: string; words: string }> = [
  { radar: "KFSD", from: "2026-06-24", to: "2026-06-30", words: "Sioux Falls radar (KFSD) outage: estimates for these dates may miss hail" },
];

export function outageFor(day: string): string | null {
  return RADAR_OUTAGES.find((o) => day >= o.from && day <= o.to)?.words ?? null;
}

/** Plain hours-and-minutes text for a source's freshness ("checked 2 h 5 min ago"). */
export function freshness(checkedAt: string, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(checkedAt).getTime()) / 60_000));
  if (minutes < 60) return `checked ${minutes} min ago`;
  const h = Math.floor(minutes / 60);
  if (h < 48) return `checked ${h} h ${pad(minutes % 60)} min ago`;
  return `checked ${Math.floor(h / 24)} days ago`;
}
