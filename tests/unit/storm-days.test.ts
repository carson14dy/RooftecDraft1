// More packed storm days (2026-11-29; docs/plan/map-toolbar-spec.md §5.4 S1, S2, S4): the shared code for several
// storm days and the draft's reading of them. The pure radar merge for several days (S2: each cell's highest estimate
// and the day it came from; −3, other values and a day with no grid kept unknown, never dropped by the maximum; −1 not
// unknown), the radar at one spot and its drawer line, the no-report day's words, the manifest's day list, the page's
// loader for several days, and the build's copies and checks of the per-day files. Synthetic grids, reports and
// manifests only: no packed public data in a test.
import { createHash } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  dayFacts,
  NO_REPORT_LINE,
  NO_REPORT_STORED,
  noRadarEstimateFor,
  noReportStored,
  radarBand,
  radarBandCells,
  radarCellIndex,
  radarDaysMerge,
  radarSpot,
  radarSpotLine,
  radarSpotUnknown,
  radarValueKind,
  reportTime,
  stormDayOf,
  type RadarGridInput,
} from "../../app/map/storm-day";
import { hostProblems } from "../../draft/artifact-host";
import { copyName, copyPacks, manifestCopy, stripAddresses } from "../../draft/map-assets";
// @ts-expect-error: plain JavaScript module without type declarations
import { LIVE_HOSTS, mapProblems } from "../../draft/pack-check.mjs";
import { stormDayEntries } from "../../draft/pack-load";

// A 2 × 3 grid (2 rows, 3 columns), 0.01° cells, row 0 the north row; values in mm.
const grid = (values: Array<number | null>, over: Partial<RadarGridInput> = {}): RadarGridInput => ({ west: -96.8, north: 43.6, nx: 3, ny: 2, dlon: 0.01, dlat: 0.01, units: "mm", values: values as number[], ...over });
const A = "2025-07-09";
const B = "2025-08-05";
const C = "2025-09-16";
const shapes = (fc: { features: Array<{ geometry: unknown }> }) => fc.features.map((f) => f.geometry);

describe("the storm day's start in Sioux Falls (S0)", () => {
  it("starts at 12:00 UTC: 6 am in winter (CST) and 7 am in summer (CDT)", () => {
    expect(stormDayOf("2026-01-15T12:00:00Z")).toBe("2026-01-15");
    expect(reportTime("2026-01-15T12:00:00Z")).toBe("6:00 am");
    expect(stormDayOf("2025-07-09T12:00:00Z")).toBe("2025-07-09");
    expect(reportTime("2025-07-09T12:00:00Z")).toBe("7:00 am");
    // One minute before is the day before, in both seasons.
    expect(stormDayOf("2026-01-15T11:59:00Z")).toBe("2026-01-14");
    expect(stormDayOf("2025-07-09T11:59:00Z")).toBe("2025-07-08");
  });
});

describe("what a MESH value is (S2's rule, Proposed 2026-11-29)", () => {
  it("reads estimates, 0, −1, −3, and every other value as unknown, never as zero", () => {
    expect([30, 0.8, 0, -1, -3].map(radarValueKind)).toEqual(["estimate", "estimate", "zero", "no_estimate", "no_coverage"]);
    for (const v of [-2, -999, -0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, null, undefined, "30"]) expect(radarValueKind(v), String(v)).toBe("other");
    expect([1, 25.39, 25.4, 50.79, 50.8, 99].map((mm) => radarBand(mm))).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it("counts a lost value (null in JSON) as other on one day, not as a zero", () => {
    const r = radarBandCells(grid([null, 10, 0, -1, -3, 30]));
    expect(r.counts).toEqual({ cells: 6, bands: [1, 1, 0], zero: 1, noEstimate: 1, noCoverage: 1, other: 1 });
  });
});

describe("several storm days' radar as one layer (S2)", () => {
  it("gives one day the bands, edge and hatch radarBandCells gives, with the day named", () => {
    const g = { west: -96.8, north: 43.6, nx: 4, ny: 3, dlon: 0.01, dlat: 0.01, units: "mm", values: [0, 10, 30, 60, -1, -3, 25.4, 50.8, 5, 5, -3, 0] };
    const one = radarBandCells(g);
    const m = radarDaysMerge([{ day: A, grid: g }]);
    expect(shapes(m.bands)).toEqual(shapes(one.bands));
    expect(m.bands.features.map((f) => f.properties)).toEqual(one.bands.features.map((f) => ({ ...f.properties, days: [A] })));
    expect(m.edge).toEqual(one.edge);
    expect(shapes(m.noCoverage)).toEqual(shapes(one.noCoverage));
    expect(m.noCoverage.features.map((f) => f.properties)).toEqual([{ kind: "no_coverage", cells: 2, days: [A] }]);
    expect(m.counts).toEqual(one.counts);
    expect(m.maxMm).toBe(one.maxMm);
    expect(m.maxDays).toEqual([A]);
    expect(m.missingDays).toEqual([]);
    expect(m.days).toEqual([{ day: A, stored: true, maxMm: 60 }]);
  });

  it("shows each cell's highest estimate with the day it came from", () => {
    const m = radarDaysMerge([
      { day: A, grid: grid([10, 30, -1, -1, 5, 60]) },
      { day: B, grid: grid([20, 10, 40, -1, -1, 52]) },
    ]);
    const props = m.bands.features.map((f) => [f.properties.band, f.properties.days, f.properties.cells]);
    // Band 0: 20 (B) and 5 (A); band 1: 30 (A) and 40 (B); band 2: 60 (A, over B's 52).
    expect(props).toEqual([
      [0, [A], 1],
      [0, [B], 1],
      [1, [A], 1],
      [1, [B], 1],
      [2, [A], 1],
    ]);
    expect(m.counts).toEqual({ cells: 6, bands: [2, 2, 1], zero: 0, noEstimate: 1, noCoverage: 0, other: 0 });
    expect(m.maxMm).toBe(60);
    expect(m.maxDays).toEqual([A]);
    expect(m.days).toEqual([
      { day: A, stored: true, maxMm: 60 },
      { day: B, stored: true, maxMm: 52 },
    ]);
    // The order the days are chosen in does not change what is drawn.
    const back = radarDaysMerge([
      { day: B, grid: grid([20, 10, 40, -1, -1, 52]) },
      { day: A, grid: grid([10, 30, -1, -1, 5, 60]) },
    ]);
    expect(back.bands).toEqual(m.bands);
    expect(back.edge).toEqual(m.edge);
    expect(back.dayEdge).toEqual(m.dayEdge);
  });

  it("draws an edge between the areas of different days of origin, whatever their bands, and none for one day", () => {
    // Cells: B, A, none / none, A, B (row 0 north). A's two cells share a day, so no edge between them.
    const m = radarDaysMerge([
      { day: A, grid: grid([10, 30, -1, -1, 5, -1]) },
      { day: B, grid: grid([20, 10, -1, -1, -1, 8]) },
    ]);
    expect(m.dayEdge.features.map((f) => f.geometry.coordinates)).toEqual([
      [
        [[-96.795, 43.605], [-96.795, 43.595]],
        [[-96.785, 43.595], [-96.785, 43.585]],
      ],
    ]);
    expect(radarDaysMerge([{ day: A, grid: grid([10, 30, -1, -1, 5, 60]) }]).dayEdge.features).toEqual([]);
    // Every cell from one day: no inner edge.
    expect(radarDaysMerge([{ day: A, grid: grid([10, 30, 50, 5, 5, 60]) }, { day: B, grid: grid([1, 1, 1, 1, 1, 1]) }]).dayEdge.features).toEqual([]);
  });

  it("names every day that ties, earliest first, and never picks one silently", () => {
    const m = radarDaysMerge([
      { day: C, grid: grid([30, -1, -1, -1, -1, 46]) },
      { day: A, grid: grid([30, -1, -1, -1, -1, 46]) },
      { day: B, grid: grid([12, -1, -1, -1, -1, 46]) },
    ]);
    // Features of a band come in the order of their joined day lists.
    expect(m.bands.features.map((f) => [f.properties.band, f.properties.days])).toEqual([
      [1, [A, B, C]],
      [1, [A, C]],
    ]);
    expect(m.maxMm).toBe(46);
    expect(m.maxDays).toEqual([A, B, C]);
  });

  it("keeps a −3 day unknown at the cell, even where another day gives an estimate (no maximum drops it)", () => {
    const m = radarDaysMerge([
      { day: A, grid: grid([30, -3, -3, -1, 10, -1]) },
      { day: B, grid: grid([-3, 20, -3, -1, -1, -1]) },
    ]);
    // Cell 0: A's 30 is drawn, and B is unknown there; cell 1: B's 20, A unknown; cell 2: both unknown.
    expect(m.bands.features.map((f) => [f.properties.band, f.properties.days, f.properties.cells])).toEqual([
      [0, [A], 1],
      [0, [B], 1],
      [1, [A], 1],
    ]);
    expect(m.noCoverage.features.map((f) => f.properties)).toEqual([
      { kind: "no_coverage", cells: 1, days: [A] },
      { kind: "no_coverage", cells: 1, days: [A, B] },
      { kind: "no_coverage", cells: 1, days: [B] },
    ]);
    // A cell with an estimate on one day and −3 on another counts in a band and in noCoverage.
    expect(m.counts).toEqual({ cells: 6, bands: [2, 1, 0], zero: 0, noEstimate: 2, noCoverage: 3, other: 0 });
  });

  it("reads −1 as no estimate computed: not unknown, not drawn, and never in place of another day's estimate", () => {
    const m = radarDaysMerge([
      { day: A, grid: grid([-1, -1, -1, -1, -1, -1]) },
      { day: B, grid: grid([12, -1, 0, -1, -1, -1]) },
    ]);
    expect(m.noCoverage.features).toEqual([]);
    expect(m.bands.features.map((f) => [f.properties.band, f.properties.days, f.properties.cells])).toEqual([[0, [B], 1]]);
    expect(m.counts).toEqual({ cells: 6, bands: [1, 0, 0], zero: 1, noEstimate: 4, noCoverage: 0, other: 0 });
    expect(m.days).toEqual([
      { day: A, stored: true, maxMm: null },
      { day: B, stored: true, maxMm: 12 },
    ]);
  });

  it("hatches any other value as unknown for its day (kind unknown), never as zero or −1", () => {
    const m = radarDaysMerge([
      { day: A, grid: grid([-999, null, -2, -3, 40, -1]) },
      { day: B, grid: grid([-3, 15, -1, -1, -1, -1]) },
    ]);
    expect(m.noCoverage.features.map((f) => f.properties)).toEqual([
      { kind: "no_coverage", cells: 1, days: [A] },
      { kind: "unknown", cells: 2, days: [A] },
      { kind: "unknown", cells: 1, days: [A, B] },
    ]);
    // The null cell keeps B's 15 mm and is still unknown for A.
    expect(m.bands.features.map((f) => [f.properties.band, f.properties.days, f.properties.cells])).toEqual([
      [0, [B], 1],
      [1, [A], 1],
    ]);
    expect(m.counts).toEqual({ cells: 6, bands: [1, 1, 0], zero: 0, noEstimate: 1, noCoverage: 2, other: 3 });
  });

  it("names a chosen day with no stored grid once, as unknown everywhere, and draws the others", () => {
    const m = radarDaysMerge([
      { day: A, grid: grid([30, -1, -1, -1, -1, -1]) },
      { day: B, grid: null },
    ]);
    expect(m.missingDays).toEqual([B]);
    expect(m.days).toEqual([
      { day: A, stored: true, maxMm: 30 },
      { day: B, stored: false, maxMm: null },
    ]);
    expect(m.bands.features.map((f) => f.properties.days)).toEqual([[A]]);
    expect(m.noCoverage.features).toEqual([]);
    const none = radarDaysMerge([{ day: B, grid: null }]);
    expect(none.missingDays).toEqual([B]);
    expect(none.bands.features).toEqual([]);
    expect(none.counts.cells).toBe(0);
    expect(none.maxMm).toBeNull();
    expect(none.maxDays).toEqual([]);
    expect(radarDaysMerge([]).days).toEqual([]);
  });

  it("refuses grids that do not line up, a day chosen twice, and a date that is not a day", () => {
    expect(() => radarDaysMerge([{ day: A, grid: grid([1, 1, 1, 1, 1, 1]) }, { day: B, grid: grid([1, 1, 1, 1, 1, 1], { west: -96.81 }) }])).toThrow(/do not line up/);
    expect(() => radarDaysMerge([{ day: A, grid: grid([1, 1, 1, 1, 1, 1]) }, { day: B, grid: grid([1, 1, 1, 1, 1, 1], { nx: 2, ny: 3 }) }])).toThrow(/do not line up/);
    expect(() => radarDaysMerge([{ day: A, grid: grid([1, 1, 1, 1, 1, 1]) }, { day: A, grid: null }])).toThrow(/chosen twice/);
    expect(() => radarDaysMerge([{ day: "2025-02-30", grid: null }])).toThrow(RangeError);
    expect(() => radarDaysMerge([{ day: A, grid: grid([1, 1]) }])).toThrow(/2 values for 3 × 2/);
  });
});

describe("the radar at one spot, for the building drawer (S0g, S2)", () => {
  // Cell centres: columns at −96.80, −96.79, −96.78; rows at 43.60 and 43.59.
  const g = grid([30, -1, -3, 0, 60, -999]);

  it("finds the cell by the server's rule, and nothing outside the grid", () => {
    expect(radarCellIndex(g, 43.6, -96.8)).toBe(0);
    expect(radarCellIndex(g, 43.5951, -96.7951)).toBe(0);
    expect(radarCellIndex(g, 43.5949, -96.7949)).toBe(4);
    expect(radarCellIndex(g, 43.59, -96.78)).toBe(5);
    expect(radarCellIndex(g, 43.606, -96.8)).toBeNull();
    expect(radarCellIndex(g, 43.6, -96.806)).toBeNull();
    expect(radarCellIndex(g, 43.584, -96.78)).toBeNull();
  });

  it("words each day's line: its band, no estimate (−1 or 0), or unknown", () => {
    const at = (lat: number, lon: number) => radarSpotLine(A, radarSpot(g, lat, lon));
    expect(at(43.6, -96.8)).toBe("Radar hail estimate at this spot on Wed Jul 9, 2025: 1 in to under 2 in.");
    expect(at(43.59, -96.79)).toBe("Radar hail estimate at this spot on Wed Jul 9, 2025: 2 in and larger.");
    expect(at(43.6, -96.79)).toBe("No radar hail estimate at this spot on Wed Jul 9, 2025.");
    expect(at(43.59, -96.8)).toBe("No radar hail estimate at this spot on Wed Jul 9, 2025.");
    expect(at(43.6, -96.78)).toBe("No radar estimate for Wed Jul 9, 2025.");
    expect(at(43.59, -96.78)).toBe("No radar estimate for Wed Jul 9, 2025.");
    expect(at(43.7, -96.8)).toBe("No radar estimate for Wed Jul 9, 2025.");
    expect(radarSpotLine(B, radarSpot(null, 43.6, -96.8))).toBe("No radar estimate for Tue Aug 5, 2025.");
    expect(noRadarEstimateFor(B)).toBe("No radar estimate for Tue Aug 5, 2025");
  });

  it("calls −3, other values, no grid and outside the grid unknown, and −1 and 0 not", () => {
    const kinds = [radarSpot(g, 43.6, -96.8), radarSpot(g, 43.6, -96.79), radarSpot(g, 43.6, -96.78), radarSpot(g, 43.59, -96.8), radarSpot(g, 43.59, -96.78), radarSpot(null, 43.6, -96.8), radarSpot(g, 43.7, -96.8)];
    expect(kinds.map((s) => s.kind)).toEqual(["estimate", "no_estimate", "no_coverage", "zero", "other", "no_grid", "outside"]);
    expect(kinds.map(radarSpotUnknown)).toEqual([false, false, true, false, true, true, true]);
    expect(kinds[0]).toEqual({ kind: "estimate", mm: 30, band: 1 });
  });
});

describe("a stored storm day with no report (the radar-only day)", () => {
  it("has the Proposed row note and line, which never say there was no storm or no hail", () => {
    const f = dayFacts([], { date: "2025-04-28", radarStored: true });
    expect(f).toMatchObject({ hail: 0, wind: 0, tornado: 0, largest: "size unknown", windNote: null, radar: "radar estimate stored" });
    expect(noReportStored(f)).toBe(true);
    expect(noReportStored({ hail: 0, wind: 1, tornado: 0 })).toBe(false);
    expect(NO_REPORT_STORED).toBe("no storm report stored");
    expect(NO_REPORT_LINE).toBe("No storm report is stored for this storm day. That is not the same as no storms or no hail.");
    for (const w of [NO_REPORT_STORED, NO_REPORT_LINE]) expect(w).not.toMatch(/^no (storm|hail)\b(?! report)|there was no|no hail fell|no damage/i);
  });
});

// ---- The manifest's day list and the page's loader -------------------------------------------------------------------

const DAYS = [
  { date: "2025-09-16", default: false, storms: "storms-2025-09-16.json", radar: "radar-2025-09-16.json", counts: { hail: 1, wind: 0, tornado: 0 }, kinds: ["hail"], largestHailIn: 1, radarStored: true, radarMaxMm: 22.6 },
  { date: "2025-07-09", default: true, storms: "storms.json", radar: "radar.json", counts: { hail: 1, wind: 1, tornado: 0 }, kinds: ["hail", "wind"], largestHailIn: 1, radarStored: true, radarMaxMm: 30 },
  { date: "2025-04-28", default: false, storms: "storms-2025-04-28.json", radar: "radar-2025-04-28.json", counts: { hail: 0, wind: 0, tornado: 0 }, kinds: [], largestHailIn: null, radarStored: true, radarMaxMm: 40 },
  { date: "2024-07-29", default: false, storms: "storms-2024-07-29.json", radar: null, counts: { hail: 0, wind: 1, tornado: 0 }, kinds: ["wind"], largestHailIn: null, radarStored: false, radarMaxMm: null },
  { date: "2024-05-06", default: false, storms: null, radar: "radar-2024-05-06.json", counts: null, kinds: null, largestHailIn: null, radarStored: true, radarMaxMm: 5 },
];

describe("the manifest's storm days (scripts/draft-pack.mjs stormDays)", () => {
  it("lists each packed day once, newest first, and falls back to the one stormDay of an older pack", () => {
    const shuffled = [DAYS[3]!, DAYS[0]!, DAYS[2]!, DAYS[1]!, DAYS[0]!, { date: "Jul 9", storms: null, radar: null }];
    expect(stormDayEntries({ stormDays: shuffled }).map((d) => d.date)).toEqual(["2025-09-16", "2025-07-09", "2025-04-28", "2024-07-29"]);
    expect(stormDayEntries({ stormDay: "2025-07-09" })).toEqual([{ date: "2025-07-09", default: true, storms: "storms.json", radar: "radar.json" }]);
    expect(stormDayEntries({ stormDay: "2025-07-09", stormDays: [] })).toHaveLength(1);
    expect(stormDayEntries({})).toEqual([]);
  });

  it("names its files only: the build's copy keeps every per-day file name and names no host", () => {
    for (const n of ["storms-2025-09-16.json", "radar-2025-09-16.json"]) expect(copyName(n)).toBe(n);
    const copy = manifestCopy({ stormDay: "2025-07-09", stormDays: DAYS, files: [] }, []);
    expect(copy.stormDays).toEqual(DAYS);
    expect(stripAddresses(DAYS)).toEqual(DAYS);
    const text = JSON.stringify(copy);
    for (const h of LIVE_HOSTS as string[]) expect(text).not.toContain(h);
  });

  it("passes draft:check's map checks and the host's rules with the per-day files", () => {
    const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
    const src: Record<string, Buffer> = {};
    for (const d of DAYS) {
      if (d.storms) src[d.storms] = Buffer.from(JSON.stringify({ stormDay: d.date, reports: { items: [] }, sources: ["https://www.spc.noaa.gov/climo/reports/x.csv"] }));
      if (d.radar) src[d.radar] = Buffer.from(JSON.stringify({ stormDay: d.date, source: "https://noaa-mrms-pds.s3.amazonaws.com/x", values: [1] }));
    }
    const manifest = { stormDay: "2025-07-09", stormDays: DAYS, files: Object.entries(src).map(([name, b]) => ({ name, bytes: b.length, sha256: sha(b) })) };
    const out = copyPacks(manifest, (n) => src[n] ?? null);
    const dist: Record<string, Buffer> = { "index.html": Buffer.from("<!doctype html>"), "map/manifest.json": Buffer.from(out.manifest) };
    for (const c of out.copies) dist["map/" + c.name] = Buffer.from(c.data);
    expect(out.copies.map((c) => c.name).sort()).toEqual(Object.keys(src).sort());
    expect(mapProblems(Object.keys(dist), (p: string) => dist[p]!)).toEqual([]);
    expect(hostProblems(Object.entries(dist).map(([path, b]) => ({ path, bytes: b.length })))).toEqual([]);
    for (const c of out.copies) for (const h of LIVE_HOSTS as string[]) expect(Buffer.from(c.data).toString("utf8"), c.name).not.toContain(h);
    // A per-day file left in the folder but not in the manifest is refused.
    dist["map/storms-2023-06-01.json"] = Buffer.from("{}");
    expect(mapProblems(Object.keys(dist), (p: string) => dist[p]!)).toEqual(["map/storms-2023-06-01.json: not in the manifest"]);
  });

  it("refuses a day's radar grid that does not line up with the default day's (several days are never resampled)", () => {
    const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
    const frame = { west: -96.8, north: 43.6, nx: 3, ny: 2, dlon: 0.01, dlat: 0.01 };
    const build = (over: Record<string, Record<string, number>>) => {
      const src: Record<string, Buffer> = {};
      for (const d of DAYS) if (d.radar) src[d.radar] = Buffer.from(JSON.stringify({ stormDay: d.date, ...frame, ...(over[d.radar] ?? {}), values: [1, 2, 3, 4, 5, 6] }));
      const files = Object.entries(src).map(([name, b]) => ({ name, bytes: b.length, sha256: sha(b) }));
      const dist: Record<string, Buffer> = { "map/manifest.json": Buffer.from(JSON.stringify({ stormDay: "2025-07-09", stormDays: DAYS, files })) };
      for (const [n, b] of Object.entries(src)) dist["map/" + n] = b;
      return mapProblems(Object.keys(dist), (p: string) => dist[p]!);
    };
    expect(build({})).toEqual([]);
    expect(build({ "radar-2025-09-16.json": { west: -96.79 } })).toEqual(["map/radar-2025-09-16.json: its radar grid does not line up with radar.json's (several days are never resampled)"]);
    expect(build({ "radar-2024-05-06.json": { nx: 2, ny: 3 }, "radar-2025-04-28.json": { dlat: 0.02 } })).toEqual([
      "map/radar-2025-04-28.json: its radar grid does not line up with radar.json's (several days are never resampled)",
      "map/radar-2024-05-06.json: its radar grid does not line up with radar.json's (several days are never resampled)",
    ]);
  });
});

describe("the page's loader for several storm days (draft/pack-load.ts)", () => {
  const BASE = "http://127.0.0.1:5179/__draft/";
  const radar = (day: string, values: number[]) => ({ stormDay: day, west: -96.8, south: 43.59, east: -96.78, north: 43.6, nx: 3, ny: 2, dlon: 0.01, dlat: 0.01, units: "mm", validTime: "x", values });
  const storms = (day: string, items: unknown[]) => ({ stormDay: day, reports: { items }, outlook: { layers: { categorical: { features: [{ properties: { words: "Marginal risk", valid: `${day}T13:00:00Z`, expires: "2099-01-01T12:00:00Z" }, geometry: null }] } } } });
  const hail = (id: string, time: string, magnitude: number | null) => ({ id, kind: "hail", time, magnitude, lat: 43.6, lon: -96.8, preliminary: true });
  const wind = (id: string, time: string) => ({ id, kind: "wind", time, magnitude: null, lat: 43.59, lon: -96.79, preliminary: true });
  let files: Record<string, string> = {};
  let fetched: string[] = [];
  const fetchedOn = (d: string) => ({ fetched: { from: d } });

  async function page(manifest: Record<string, unknown>, map: Record<string, unknown>) {
    files = Object.fromEntries(Object.entries({ "manifest.json": manifest, ...map }).map(([n, v]) => [`map/${n}`, typeof v === "string" ? v : JSON.stringify(v)]));
    fetched = [];
    vi.stubGlobal("document", { baseURI: BASE + "Maps.dc.html" });
    vi.stubGlobal("fetch", async (url: string) => {
      fetched.push(url);
      const body = url.startsWith(BASE) ? files[url.slice(BASE.length)] : undefined;
      return body === undefined ? new Response("not found", { status: 404 }) : new Response(body, { status: 200 });
    });
    vi.resetModules();
    return (await import("../../draft/pack-load")).loadPackIndex();
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const map = {
    "storms.json": storms("2025-07-09", [hail("a1", "2025-07-10T05:17:00Z", 1.25), wind("a2", "2025-07-10T05:23:00Z")]),
    "radar.json": radar("2025-07-09", [10, 30, -1, -1, -3, 0]),
    "storms-2025-09-16.json": storms("2025-09-16", [hail("c1", "2025-09-17T00:58:00Z", 1.25)]),
    "radar-2025-09-16.json": radar("2025-09-16", [-1, 12, -1, -1, -1, -1]),
    "storms-2025-04-28.json": storms("2025-04-28", []),
    "radar-2025-04-28.json": radar("2025-04-28", [40, -1, -1, -1, -1, -1]),
    "storms-2024-07-29.json": storms("2024-07-29", [wind("d1", "2024-07-30T09:21:00Z")]),
    "radar-2024-05-06.json": radar("2024-05-06", [5, -1, -1, -1, -1, -1]),
  };
  const listed = (names: string[]) => names.map((name) => ({ name, bytes: 1, ...(name.startsWith("storms") ? fetchedOn("2026-11-29T11:36:00Z") : fetchedOn("2026-11-29T04:44:00Z")) }));
  const manifest = { stormDay: "2025-07-09", stormDays: DAYS, files: listed(Object.keys(map)) };

  it("reads every listed day into the pinned day shape, newest first, the default day's fields unchanged", async () => {
    const idx = (await page(manifest, map))!;
    expect(idx.days.map((d) => [d.day.date, d.isDefault])).toEqual([
      ["2025-09-16", false],
      ["2025-07-09", true],
      ["2025-04-28", false],
      ["2024-07-29", false],
    ]);
    // The one-day API is the default day's.
    const def = idx.days.find((d) => d.isDefault)!;
    expect(idx.day).toBe(def.day);
    expect(idx.reports).toBe(def.reports);
    expect(idx.radarGeo).toBe(def.radarGeo);
    [-96.805, 43.585, -96.775, 43.605].forEach((v, i) => expect(idx.radarBox![i]).toBeCloseTo(v, 9));
    expect(idx.outlook).toBe(def.outlook);
    expect(idx.checked).toEqual({ reports: "Nov 29, 2026", radar: "Nov 29, 2026" });
    expect(idx.day).toEqual({ date: "2025-07-09", label: "Wed Jul 9, 2025", sample: true, hail: 1, largest: "1.25 in", largestHailIn: 1.25, wind: 1, windNote: "speed unknown", tornado: 0, radar: "radar estimate stored" });
    // Each report carries its storm day; the other days' facts, outlook and radar are their own.
    expect(idx.days.flatMap((d) => d.reports.map((r) => [r.id, r.day]))).toEqual([
      ["c1", "2025-09-16"],
      ["a1", "2025-07-09"],
      ["a2", "2025-07-09"],
      ["d1", "2024-07-29"],
    ]);
    const sep = idx.days[0]!;
    expect(sep.day).toMatchObject({ label: "Tue Sep 16, 2025", hail: 1, wind: 0, radar: "radar estimate stored" });
    expect(sep.radar?.values).toEqual([-1, 12, -1, -1, -1, -1]);
    expect(sep.radarGeo?.maxMm).toBe(12);
    expect(sep.outlookValid).toMatch(/^forecast, valid Tue Sep 16, 2025, 8:00 am to /);
    expect(sep.outlook.features).toHaveLength(1);
    // Every request is a relative file in map/.
    expect(fetched.every((u) => u.startsWith(BASE + "map/"))).toBe(true);
    expect(fetched.slice(0, 3)).toEqual([BASE + "map/manifest.json", BASE + "map/storms.json", BASE + "map/radar.json"]);
  });

  it("reads the radar-only day as a day with a radar estimate and no report, never as no storm", async () => {
    const idx = (await page(manifest, map))!;
    const apr = idx.days.find((d) => d.day.date === "2025-04-28")!;
    expect(apr.reports).toEqual([]);
    expect(apr.day).toMatchObject({ hail: 0, wind: 0, tornado: 0, radar: "radar estimate stored" });
    expect(noReportStored(apr.day)).toBe(true);
    expect(apr.radarGeo?.counts.bands).toEqual([0, 1, 0]);
  });

  it("gives a day with no radar file no radar estimate stored, and lists a day with no storms file as unavailable", async () => {
    const idx = (await page(manifest, map))!;
    const jul = idx.days.find((d) => d.day.date === "2024-07-29")!;
    expect(jul.day.radar).toBe("no radar estimate stored");
    expect([jul.radar, jul.radarGeo, jul.radarBox]).toEqual([null, null, null]);
    expect(jul.checked.radar).toBe("date not on file");
    // 2024-05-06 has a radar file but its storms file was not written: unavailable, with no row and no facts.
    expect(idx.days.some((d) => d.day.date === "2024-05-06")).toBe(false);
    expect(idx.unavailableDays).toEqual(["2024-05-06"]);
    expect(fetched).not.toContain(BASE + "map/radar-2024-05-06.json");
  });

  it("lists the radar-only day as unavailable when its radar file does not read: it then holds nothing to show", async () => {
    for (const r of [undefined, "not json", radar("2025-04-29", [40, -1, -1, -1, -1, -1]), { ...radar("2025-04-28", [40]), nx: 3, ny: 2 }]) {
      const m = { ...map } as Record<string, unknown>;
      if (r === undefined) delete m["radar-2025-04-28.json"];
      else m["radar-2025-04-28.json"] = r;
      const idx = (await page({ ...manifest, files: listed(Object.keys(map)) }, m))!;
      expect(idx.days.some((d) => d.day.date === "2025-04-28")).toBe(false);
      expect(idx.unavailableDays).toEqual(["2025-04-28", "2024-05-06"]);
    }
  });

  it("never takes a file for another day, a file that does not read, or one the manifest does not list", async () => {
    const bad = {
      ...map,
      "storms-2025-09-16.json": storms("2025-09-17", []),
      "storms-2025-04-28.json": "not json",
      "radar-2024-05-06.json": radar("2024-05-06", [1]),
    };
    const m2 = { ...manifest, files: listed(Object.keys(bad).filter((n) => n !== "storms-2024-07-29.json")) };
    const idx = (await page(m2, { ...bad, "radar.json": radar("2025-07-10", [1, 1, 1, 1, 1, 1]) }))!;
    expect(idx.days.map((d) => d.day.date)).toEqual(["2025-07-09"]);
    expect(idx.unavailableDays).toEqual(["2025-09-16", "2025-04-28", "2024-07-29", "2024-05-06"]);
    expect(fetched).not.toContain(BASE + "map/storms-2024-07-29.json");
    // The default day's radar file names another day: no radar estimate stored for it.
    expect(idx.day.radar).toBe("no radar estimate stored");
    expect(idx.radarGeo).toBeNull();
  });

  it("reads an older pack with one stormDay and no stormDays as one day", async () => {
    const idx = (await page({ stormDay: "2025-07-09", files: listed(["storms.json"]) }, { "storms.json": map["storms.json"] }))!;
    expect(idx.days.map((d) => d.day.date)).toEqual(["2025-07-09"]);
    expect(idx.unavailableDays).toEqual([]);
    expect(fetched).toEqual([BASE + "map/manifest.json", BASE + "map/storms.json"]);
  });
});
