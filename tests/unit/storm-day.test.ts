// A storm day on the live map (2026-11-28; docs/plan/map-toolbar-spec.md O6 to O9, K1, K4, K5, S0b, §5.3; decision
// 9 (a)): which reports show, their words, the radar bands, the stored area and the outlook labels. Synthetic reports.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  bandWords,
  dayFacts,
  dayLabel,
  dayLabelShort,
  dayPassesSize,
  inches,
  largestHail,
  OUTLOOK_AREA,
  OUTLOOK_TIME_UNKNOWN,
  OUTSIDE_STORED_AREA_NOTE,
  outlookFeatures,
  outlookValid,
  RADAR_STEPS_IN,
  radarBandCells,
  radarKeyLines,
  REPORT_CAUTION,
  EARLY_REPORT,
  reportAria,
  reportLetter,
  reportLine,
  reportsShown,
  reportedInches,
  reportSize,
  reportTime,
  reportTitle,
  reportWhen,
  shortDay,
  sizeTileMin,
  STORM_KEY,
  storedAreaMask,
  stormDayOf,
  viewLeavesStoredArea,
  WIND_MARK_MPH,
  windMarked,
  windWords,
  type StormPoint,
} from "../../app/map/storm-day";

const ROOT = path.resolve(__dirname, "../..");
const pinned = readFileSync(path.join(ROOT, "design/canvas/v1/Maps.dc.html"), "utf8");

// 21:52 UTC on Jul 9 is 4:52 pm in Sioux Falls (CDT); 03:10 UTC on Jul 10 is still the Jul 9 storm day.
const hailBig: StormPoint = { id: "h1", kind: "hail", time: "2025-07-09T21:52:00Z", magnitude: 1.75, fScale: null, place: "4 WSW Sioux Falls", county: "MINNEHAHA", lat: 43.53, lon: -96.8 };
const hailUnknown: StormPoint = { id: "h2", kind: "hail", time: "2025-07-10T03:10:00Z", magnitude: null, place: "Brandon", county: "MINNEHAHA", lat: 43.59, lon: -96.57 };
const windUnknown: StormPoint = { id: "w1", kind: "wind", occurredAt: "2025-07-09T22:05:00Z", magnitude: null, place: "Tea", county: "LINCOLN", lat: 43.45, lon: -96.83 };
const windStrong: StormPoint = { id: "w2", kind: "wind", time: "2025-07-09T22:20:00Z", magnitude: 60, lat: 43.5, lon: -96.7 };
const tornado: StormPoint = { id: "t1", kind: "tornado", time: "2025-07-09T23:00:00Z", magnitude: null, fScale: null, lat: 43.6, lon: -96.9 };
const all = [hailBig, hailUnknown, windUnknown, windStrong, tornado];
const allKinds = { Hail: true, Wind: true, Tornado: true };

describe("settings from constants.md", () => {
  it("uses STM-1, STM-2 and STM-3 as docs/spec/constants.md sets them", () => {
    const text = readFileSync(path.join(ROOT, "docs/spec/constants.md"), "utf8");
    expect(text).toMatch(/\| STM-1 \| Hail shading, first step \| 1 inch \|/);
    expect(text).toMatch(/\| STM-2 \| Hail shading, second step \| 2 inches \|/);
    expect(text).toMatch(/\| STM-3 \| Wind line \| 58 mph and over \|/);
    expect(RADAR_STEPS_IN).toEqual([1, 2]);
    expect(WIND_MARK_MPH).toBe(58);
  });
});

describe("days and times", () => {
  it("names days as the pin does", () => {
    expect(shortDay("2025-07-09")).toBe("Jul 9");
    expect(dayLabel("2025-07-09")).toBe("Wed Jul 9, 2025");
    expect(dayLabel("2026-11-13")).toBe("Fri Nov 13, 2026");
    expect(dayLabelShort("2025-07-09")).toBe("Wed Jul 9");
    expect(() => shortDay("2025-02-30")).toThrow(RangeError);
  });

  it("puts an instant in its storm day, which runs 12:00 to 12:00 UTC", () => {
    expect(stormDayOf("2025-07-09T12:00:00Z")).toBe("2025-07-09");
    expect(stormDayOf("2025-07-10T03:10:00Z")).toBe("2025-07-09");
    expect(stormDayOf("2025-07-10T11:59:00Z")).toBe("2025-07-09");
    expect(stormDayOf("2025-07-09T11:59:00Z")).toBe("2025-07-08");
  });

  it("prints Sioux Falls clock times", () => {
    expect(reportTime("2025-07-09T21:52:00Z")).toBe("4:52 pm");
    expect(reportTime("2025-07-10T03:10:00Z")).toBe("10:10 pm");
    expect(reportTime("2026-01-15T18:05:00Z")).toBe("12:05 pm");
  });
});

describe("report words (O6, O9, S0b)", () => {
  it("gives the mark's letter, the popover title and the size, keeping unknowns unknown", () => {
    expect(all.map(reportLetter)).toEqual(["H", "H", "W", "W", "T"]);
    expect(reportTitle(windUnknown)).toBe("Wind report");
    expect(reportSize(hailBig)).toBe("1.75 in reported");
    expect(reportSize(hailUnknown)).toBe("size unknown");
    expect(reportSize(windUnknown)).toBe("speed unknown");
    expect(reportSize(windStrong)).toBe("60 mph");
    expect(reportSize({ kind: "tornado", magnitude: null, fScale: "EF1" })).toBe("EF1");
    expect(reportSize(tornado)).toBe("strength not rated");
    expect(inches(1)).toBe("1");
    expect(inches(1.25)).toBe("1.25");
  });

  it("prints a reported hail size to two places, as the app's other storm words do", () => {
    expect(reportSize({ kind: "hail", magnitude: 1.5 })).toBe("1.50 in reported");
    expect(reportSize({ kind: "hail", magnitude: 1 })).toBe("1.00 in reported");
    expect(reportedInches(1.25)).toBe("1.25");
    // packages/domain reportWords and BuildingPanel print the same two places, and the same unrated-tornado words.
    const domain = readFileSync(path.join(ROOT, "packages/domain/src/storm.ts"), "utf8");
    expect(domain).toContain("${r.magnitude.toFixed(2)} in reported");
    expect(domain).toContain("Tornado reported, strength not rated");
  });

  it("labels a mark in the pinned form: kind, size, day, time", () => {
    expect(reportAria(hailBig)).toBe("Hail report, 1.75 in reported, Wed Jul 9, 4:52 pm. Open the report");
    expect(reportAria(hailUnknown)).toBe("Hail report, size unknown, Wed Jul 9, 10:10 pm. Open the report");
    expect(reportAria(windUnknown)).toBe("Wind report, speed unknown, Wed Jul 9, 5:05 pm. Open the report");
    // The pinned template these follow.
    expect(pinned).toContain("label: r.kind + ' report, ' + (/not given/.test(r.size) ? 'size unknown' : r.size) + ', ' + day.label.replace(/, \\d{4}$/, '') + ', ' + r.at + '. Open the report'");
  });

  it("writes the popover line with the place parts", () => {
    expect(reportLine(hailBig)).toBe("Hail · 1.75 in reported · Wed Jul 9, 4:52 pm · 4 WSW Sioux Falls · Minnehaha County");
    expect(reportLine(windStrong, "early report")).toBe("Wind · 60 mph · Wed Jul 9, 5:20 pm · early report");
    expect(pinned).toContain(REPORT_CAUTION);
  });

  it("names a report after midnight by its own date, not the storm day's (R2)", () => {
    // 05:42 UTC on Jul 10 is 12:42 am on Thu Jul 10 in Sioux Falls, inside the Jul 9 storm day.
    const late: StormPoint = { id: "h9", kind: "hail", time: "2025-07-10T05:42:00.000Z", magnitude: 1, place: "5 W Sioux Falls", county: "MINNEHAHA", lat: 43.54, lon: -96.82 };
    expect(stormDayOf(late.time!)).toBe("2025-07-09");
    expect(reportWhen(late)).toBe("Thu Jul 10, 12:42 am");
    expect(reportAria(late)).toBe("Hail report, 1.00 in reported, Thu Jul 10, 12:42 am. Open the report");
    expect(reportLine(late)).toBe("Hail · 1.00 in reported · Thu Jul 10, 12:42 am · 5 W Sioux Falls · Minnehaha County");
    // 03:10 UTC on Jul 10 is still 10:10 pm on Wed Jul 9 locally.
    expect(reportWhen(hailUnknown)).toBe("Wed Jul 9, 10:10 pm");
  });

  it("notes a preliminary report as the pin does ('early report'), unless told otherwise", () => {
    const prelim = { ...hailBig, preliminary: true };
    expect(EARLY_REPORT).toBe("early report");
    expect(reportLine(prelim)).toBe("Hail · 1.75 in reported · Wed Jul 9, 4:52 pm · 4 WSW Sioux Falls · Minnehaha County · early report");
    expect(reportLine(prelim, "")).toBe("Hail · 1.75 in reported · Wed Jul 9, 4:52 pm · 4 WSW Sioux Falls · Minnehaha County");
    expect(reportAria(prelim)).toBe("Hail report, 1.75 in reported, Wed Jul 9, 4:52 pm. Open the report");
    expect(pinned).toContain("'early report'");
  });

  it("marks wind of 58 mph and over, and never a wind report with no speed", () => {
    expect(windMarked(windStrong)).toBe(true);
    expect(windMarked({ kind: "wind", magnitude: 58 })).toBe(true);
    expect(windMarked({ kind: "wind", magnitude: 57 })).toBe(false);
    expect(windMarked(windUnknown)).toBe(false);
    expect(windMarked(hailBig)).toBe(false);
  });
});

describe("which reports show (D113.13)", () => {
  it("follows the kind tiles", () => {
    expect(reportsShown(all, allKinds, "Any size", { largestHailIn: 1.75 }).map((r) => r.id)).toEqual(["h1", "h2", "w1", "w2", "t1"]);
    expect(reportsShown(all, { Hail: true, Wind: false, Tornado: true }, "Any size", { largestHailIn: 1.75 }).map((r) => r.id)).toEqual(["h1", "h2", "t1"]);
    expect(reportsShown(all, { hail: true }, "Any size", { largestHailIn: 1.75 }).map((r) => r.id)).toEqual(["h1", "h2"]);
    expect(reportsShown(all, {}, "Any size", { largestHailIn: 1.75 })).toEqual([]);
  });

  it("filters hail by the day's largest size: every hail point, size-unknown ones too, while the day passes", () => {
    expect(reportsShown(all, allKinds, "1.75 in or more", { largestHailIn: 1.75 }).map((r) => r.id)).toEqual(["h1", "h2", "w1", "w2", "t1"]);
    expect(reportsShown(all, allKinds, "1.75 in or more", { largestHailIn: 1.25 }).map((r) => r.id)).toEqual(["w1", "w2", "t1"]);
    expect(reportsShown(all, allKinds, "1 in or more", { largestHailIn: null }).map((r) => r.id)).toEqual(["w1", "w2", "t1"]);
    expect(reportsShown(all, allKinds, "Any size", { largestHailIn: null }).map((r) => r.id)).toEqual(["h1", "h2", "w1", "w2", "t1"]);
  });

  it("reads the pinned day's largest words when no number is given", () => {
    expect(reportsShown(all, allKinds, "1.75 in or more", { largest: "1.75 in reported" })).toHaveLength(5);
    expect(reportsShown(all, allKinds, "1 in or more", { largest: "size unknown" })).toHaveLength(3);
  });

  it("knows the tiles and the day's largest size", () => {
    expect(["Any size", "1 in or more", "1.75 in or more"].map(sizeTileMin)).toEqual([0, 1, 1.75]);
    expect(dayPassesSize(null, "Any size")).toBe(true);
    expect(dayPassesSize(null, "1 in or more")).toBe(false);
    expect(dayPassesSize(1, "1 in or more")).toBe(true);
    expect(largestHail(all)).toBe(1.75);
    expect(largestHail([hailUnknown, windStrong])).toBeNull();
  });

  it("counts a day in the pinned row shape", () => {
    expect(dayFacts(all, { date: "2025-07-09", radarStored: true })).toEqual({ hail: 2, largest: "1.75 in", largestHailIn: 1.75, wind: 2, windNote: "largest 60 mph (1 speed unknown)", tornado: 1, radar: "radar estimate stored", outage: null });
    expect(dayFacts([hailUnknown, windUnknown], { date: "2025-07-09", radarStored: false })).toMatchObject({ largest: "size unknown", windNote: "speed unknown", radar: "no radar estimate stored" });
    expect(dayFacts([hailBig], { date: "2025-07-09", radarStored: false }).windNote).toBeNull();
    expect(dayFacts([windStrong], { date: "2025-07-09", radarStored: false }).windNote).toBe("60 mph");
    expect(dayFacts([{ ...hailBig, magnitude: 1.5 }], { date: "2025-07-09", radarStored: false }).largest).toBe("1.50 in");
  });

  it("never hides a wind report whose speed is unknown (decision 9 (a), R1)", () => {
    const w = (magnitude: number | null): StormPoint => ({ ...windStrong, magnitude });
    expect(windWords([])).toBeNull();
    expect(windWords([hailBig])).toBeNull();
    expect(windWords([w(61)])).toBe("61 mph");
    expect(windWords([w(null)])).toBe("speed unknown");
    expect(windWords([w(61), w(null)])).toBe("largest 61 mph (1 speed unknown)");
    expect(windWords([w(61), w(58), w(null), w(null)])).toBe("largest 61 mph (2 speed unknown)");
    expect(windWords([w(61), w(58)])).toBe("largest 61 mph");
    expect(windWords([w(null), w(null)])).toBe("speed unknown");
  });

  it("flags a day inside the Sioux Falls radar outage (§5.3), and refuses a bad date", () => {
    expect(dayFacts([], { date: "2026-06-27", radarStored: true }).outage).toBe("Sioux Falls radar (KFSD) outage: estimates for these dates may miss hail");
    expect(dayFacts([], { date: "2026-06-24", radarStored: true }).outage).not.toBeNull();
    expect(dayFacts([], { date: "2026-06-30", radarStored: true }).outage).not.toBeNull();
    expect(dayFacts([], { date: "2026-07-01", radarStored: true }).outage).toBeNull();
    expect(() => dayFacts([], { date: "Jun 27", radarStored: true })).toThrow(RangeError);
  });
});

describe("radar bands (O7, O8)", () => {
  // 3 rows by 4 columns, 0.01° cells, row 0 the north row. Values in mm.
  const values = [
    0, 10, 30, 60,
    -1, -3, 25.4, 50.8,
    5, 5, -999, 0,
  ];
  const packGrid = { west: -96.8, north: 43.6, nx: 4, ny: 3, dlon: 0.01, dlat: 0.01, values, units: "mm" };
  const servedGrid = { west: -96.8, north: 43.6, cols: 4, rows: 3, di: 0.01, dj: 0.01, values };

  it("bins MESH mm into the three bands at 1 in (25.4 mm) and 2 in (50.8 mm), and counts the rest", () => {
    const r = radarBandCells(packGrid);
    expect(r.counts).toEqual({ cells: 12, bands: [3, 2, 2], zero: 2, noEstimate: 1, noCoverage: 1, other: 1 });
    expect(r.maxMm).toBe(60);
    expect(r.bands.features.map((f) => [f.properties.band, f.properties.words, f.properties.cells])).toEqual([
      [0, "Under 1 in", 3],
      [1, "1 in to under 2 in", 2],
      [2, "2 in and larger", 2],
    ]);
  });

  it("reads the served grid's names the same way", () => {
    expect(radarBandCells(servedGrid)).toEqual(radarBandCells(packGrid));
  });

  it("merges adjacent cells of a band into rectangles", () => {
    const r = radarBandCells(packGrid);
    const band = (b: number) => r.bands.features.find((f) => f.properties.band === b)!.geometry.coordinates;
    // Band 0: the lone 10 mm cell, and the two 5 mm cells side by side as one rectangle.
    expect(band(0)).toHaveLength(2);
    // Band 1: 30 mm (row 0, col 2) above 25.4 mm (row 1, col 2): one rectangle two rows tall.
    expect(band(1)).toHaveLength(1);
    const [ring] = band(1)[0]!;
    const xs = ring!.map((p) => p[0]);
    const ys = ring!.map((p) => p[1]);
    expect(Math.min(...xs)).toBeCloseTo(-96.785, 6);
    expect(Math.max(...xs)).toBeCloseTo(-96.775, 6);
    expect(Math.max(...ys)).toBeCloseTo(43.605, 6);
    expect(Math.min(...ys)).toBeCloseTo(43.585, 6);
    // Band 2: 60 and 50.8 in column 3, rows 0 and 1.
    expect(band(2)).toHaveLength(1);
  });

  it("returns outside-coverage cells to hatch, and never draws -1 or zero cells", () => {
    const r = radarBandCells(packGrid);
    expect(r.noCoverage.features).toHaveLength(1);
    expect(r.noCoverage.features[0]!.properties).toEqual({ kind: "no_coverage", cells: 1 });
    const drawn = r.bands.features.reduce((n, f) => n + f.geometry.coordinates.length, 0) + r.noCoverage.features[0]!.geometry.coordinates.length;
    expect(drawn).toBe(5);
  });

  it("traces the outer edge of the cells above zero as joined lines", () => {
    const one = radarBandCells({ west: 0, north: 0, nx: 3, ny: 3, dlon: 1, dlat: 1, values: [0, 0, 0, 0, 30, 0, 0, 0, 0] });
    const lines = one.edge.features[0]!.geometry.coordinates;
    expect(lines).toHaveLength(4);
    const block = radarBandCells({ west: 0, north: 0, nx: 2, ny: 2, dlon: 1, dlat: 1, values: [5, 5, 5, 5] });
    expect(block.edge.features[0]!.geometry.coordinates).toHaveLength(4);
    expect(block.bands.features[0]!.geometry.coordinates).toHaveLength(1);
    expect(radarBandCells({ west: 0, north: 0, nx: 1, ny: 1, dlon: 1, dlat: 1, values: [0] }).edge.features).toEqual([]);
  });

  it("takes other steps when given, and refuses a grid it cannot read", () => {
    expect(radarBandCells(packGrid, [0.5, 1]).counts.bands).toEqual([3, 0, 4]);
    expect(() => radarBandCells({ ...packGrid, units: "in" })).toThrow(/only mm/);
    expect(() => radarBandCells({ ...packGrid, values: [1, 2] })).toThrow(/2 values for 4 × 3/);
    expect(() => radarBandCells({ west: 0, north: 0, values: [] })).toThrow(/no size/);
  });

  it("words the bands and the Map key lines as the pin does, with the day's short date", () => {
    expect(bandWords()).toEqual(["Under 1 in", "1 in to under 2 in", "2 in and larger"]);
    for (const w of bandWords()) expect(pinned).toContain(`t: '${w}'`);
    expect(radarKeyLines("2025-07-09")).toEqual(["Jul 9 radar hail: under 1 in", "Jul 9 radar hail: 1 in to under 2 in", "Jul 9 radar hail: 2 in and larger"]);
  });
});

describe("the stored storm area (§5.3)", () => {
  const area = [-97.05, 43.35, -96.45, 43.75] as const;

  it("hatches the outside, with the area as the hole, and draws its edge", () => {
    const fc = storedAreaMask(area);
    const outside = fc.features.find((f) => f.properties.role === "outside")!;
    const edge = fc.features.find((f) => f.properties.role === "edge")!;
    expect(outside.geometry.type).toBe("Polygon");
    expect(outside.geometry.coordinates).toHaveLength(2);
    expect(outside.geometry.coordinates[1]).toEqual([[-97.05, 43.35], [-97.05, 43.75], [-96.45, 43.75], [-96.45, 43.35], [-97.05, 43.35]]);
    expect(edge.geometry.type).toBe("LineString");
    expect(edge.geometry.coordinates).toHaveLength(5);
    expect(storedAreaMask({ west: -97.05, south: 43.35, east: -96.45, north: 43.75 })).toEqual(fc);
  });

  it("knows when the view crosses the edge", () => {
    expect(viewLeavesStoredArea([-96.8, 43.5, -96.7, 43.6], area)).toBe(false);
    expect(viewLeavesStoredArea([-97.2, 43.5, -96.7, 43.6], area)).toBe(true);
    expect(viewLeavesStoredArea({ west: -96.8, south: 43.5, east: -96.7, north: 43.8 }, area)).toBe(true);
    expect(OUTSIDE_STORED_AREA_NOTE).toBe("Part of the view is outside the stored storm area: no storm data there, not “no hail”.");
  });
});

describe("key entries (K4, K5)", () => {
  it("keeps the pinned Storm key words", () => {
    expect(pinned).toContain(STORM_KEY.hail);
    expect(pinned).toContain(STORM_KEY.radar);
    expect(pinned).toContain(STORM_KEY.windMark);
    expect(STORM_KEY.windMark).toBe(`Wind ${WIND_MARK_MPH} mph and over`);
  });

  it("never says damage", () => {
    const words = [...Object.values(STORM_KEY), REPORT_CAUTION, OUTSIDE_STORED_AREA_NOTE, ...all.map((r) => reportAria(r)), ...all.map((r) => reportLine(r))].join(" ").toLowerCase();
    for (const banned of ["this roof was hit", "confirmed hail", "hail damage confirmed"]) expect(words).not.toContain(banned);
  });
});

describe("the outlook (O17)", () => {
  it("keeps the categorical and hail areas, each labelled as a forecast with its valid time", () => {
    const geometry = { type: "Polygon", coordinates: [[[-97, 43], [-96, 43], [-96, 44], [-97, 43]]] };
    const layers = {
      categorical: { features: [{ properties: { label: "MRGL", words: "Marginal Risk", valid: "2025-07-09T13:00:00Z", expires: "2025-07-10T12:00:00Z", fill: "#7CB27C", stroke: "#3C773C", dn: 3 }, geometry }] },
      hail: { features: [{ properties: { label: "0.05", words: "5 % Hail Risk", valid: "2025-07-09T13:00:00Z", expires: "2025-07-10T12:00:00Z" }, geometry }] },
      wind: { features: [{ properties: { words: "Wind" }, geometry }] },
    };
    const fc = outlookFeatures(layers);
    expect(fc.features.map((f) => f.properties.layer)).toEqual(["categorical", "hail"]);
    expect(fc.features[0]!.properties.label).toBe("Marginal Risk (forecast, valid Wed Jul 9, 2025, 8:00 am to Thu Jul 10, 2025, 7:00 am)");
    expect(fc.features[0]!.properties.fill).toBe("#7CB27C");
  });

  it("says when the valid time is unknown, and never shows the bare SPC code", () => {
    const geometry = { type: "Polygon", coordinates: [[[-97, 43], [-96, 43], [-96, 44], [-97, 43]]] };
    const label = (properties: { label?: string | null; words?: string | null; valid?: string | null; expires?: string | null }, which?: string[]) => outlookFeatures({ categorical: { features: [{ properties, geometry }] }, hail: { features: [{ properties, geometry }] } }, which).features[0]!.properties.label;
    expect(label({ words: "General Thunderstorms Risk" })).toBe("General Thunderstorms Risk (forecast, valid time unknown)");
    expect(label({ words: "Marginal Risk", valid: "2025-07-09T13:00:00Z", expires: null })).toBe("Marginal Risk (forecast, valid time unknown)");
    expect(label({ label: "TSTM", words: null })).toBe("Outlook area (forecast, valid time unknown)");
    expect(label({ label: "0.05", words: "  " }, ["hail"])).toBe("Outlook area (forecast, valid time unknown)");
    expect(label({ label: "0.05", valid: "2025-07-09T13:00:00Z", expires: "2025-07-10T12:00:00Z" }, ["hail"])).toBe("Outlook area (forecast, valid Wed Jul 9, 2025, 8:00 am to Thu Jul 10, 2025, 7:00 am)");
    expect([OUTLOOK_AREA, OUTLOOK_TIME_UNKNOWN]).toEqual(["Outlook area", "forecast, valid time unknown"]);
    // The valid time keeps its year: an archived outlook never reads like a current forecast (R2).
    expect(outlookValid({ valid: "2025-07-09T13:00:00Z", expires: "2025-07-10T12:00:00Z" })).toBe("forecast, valid Wed Jul 9, 2025, 8:00 am to Thu Jul 10, 2025, 7:00 am");
    expect(outlookValid({ valid: "2025-07-09T13:00:00Z" })).toBe("forecast, valid time unknown");
  });
});
