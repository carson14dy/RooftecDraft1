// The Storms tab's storm tools in the draft (spec §5.4 S1, S2, S4; 2026-11-29; draft/storm-tools.ts and the board in
// draft/live-maps.ts). Synthetic days, reports, grids and building points only: no packed public data in a test.
// Covered: every packed day lists under its own date (the radar-only day under Hail and Any size only), the Period
// note, one day by default and several by opt-in, the tiles taking days off one by one, "Take it off the map", the
// address round trip and the drawn Nov 13, the radar of several days (each cell's highest estimate and its day, ties,
// −1 never unknown, −3 and a missing grid unknown), the keys and the status line, the calendar, the filter by storm,
// and the building card's lines per day.
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { decodeBuildings, encodeBuildings } from "../../app/map/pack";
import { noRadarEstimateFor, STORM_KEY, type StormPoint } from "../../app/map/storm-day";
import { boardProps, type LogicClass } from "../../app/ui/dc";
import { liveMapsClass, patchBag, RT } from "../../draft/live-maps";
import { packedDay, type RadarFile, type StormsFile } from "../../draft/pack-load";
import { calView, nearView, periodView, pickerView } from "../../draft/storm-tools-view";
import {
  askedLine, calDays, calendarTop, cardStormLines, dayShows, dayTags, hashWithStorms, joinWords, monthWeeks, nearKeep, nearLines, noReportLine, notInFilter, notPackedLine, offTheMap,
  openMonth, PERIOD_NOTE, periodKeeps, RADAR_HIGHEST, radarForDays, sampleLine, storedMonths, stormsInHash, unavailableLine, unpackedDayLine, type DayPack,
} from "../../draft/storm-tools";

type Logic = Record<string, any>;

// ---- Synthetic days: four storm days on one 2 x 2 grid -------------------------------------------------------------

const GRID = { west: -96.75, north: 43.55, south: 43.54, east: -96.74, nx: 2, ny: 2, dlon: 0.01, dlat: 0.01, units: "mm" };
const grid = (day: string, values: number[]): RadarFile => ({ ...GRID, values, stormDay: day });
const item = (id: string, kind: string, time: string, magnitude: number | null, lat: number, lon: number) => ({ id, kind, time, magnitude, place: "Synthetic " + id, county: "Minnehaha", lat, lon, preliminary: true });
const storms = (day: string, items: ReturnType<typeof item>[]): StormsFile => ({ stormDay: day, reports: { items }, outlook: { layers: {} } });
const CHECKED = { reports: "Nov 29, 2026", radar: "Nov 29, 2026" };

// Jul 9: a 1.25 in hail report and a 63 mph wind report; radar 10, 30, −1, 60 mm.
const JUL9 = packedDay("2025-07-09", storms("2025-07-09", [item("h1", "hail", "2025-07-10T05:17:00Z", 1.25, 43.55, -96.75), item("w1", "wind", "2025-07-10T05:23:00Z", 63, 43.545, -96.745)]), grid("2025-07-09", [10, 30, -1, 60]), { reports: "Nov 28, 2026", radar: "Nov 28, 2026" }, true);
// Aug 5: a 1.5 in hail report; radar 40, 30, −3, 5 mm (a no-coverage cell, which no real packed grid holds).
const AUG5 = packedDay("2025-08-05", storms("2025-08-05", [item("h2", "hail", "2025-08-06T03:08:00Z", 1.5, 43.6, -96.9)]), grid("2025-08-05", [40, 30, -3, 5]), CHECKED, false);
// Jul 28: wind only, of unknown speed; no radar grid stored.
const JUL28 = packedDay("2025-07-28", storms("2025-07-28", [item("w2", "wind", "2025-07-29T01:26:00Z", null, 43.55, -96.74)]), null, CHECKED, false);
// Apr 28: no report in the area, a radar grid stored (the radar-only day).
const APR28 = packedDay("2025-04-28", storms("2025-04-28", []), grid("2025-04-28", [20, -1, -1, -1]), CHECKED, false);
const DAYS = [AUG5, JUL28, JUL9, APR28];

// Building points: one at the Jul 9 hail report, one 700 m east of it, one 2 km north, one far away.
const INDEX = decodeBuildings(encodeBuildings([[-96.75, 43.55], [-96.7413, 43.55], [-96.75, 43.568], [-96.5, 43.7]]));

let Maps: LogicClass;
let meta: { props: Record<string, unknown> };
let Live: new (props?: Record<string, unknown>) => Logic;

function packs() {
  const host = { style: { setProperty() {} }, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) };
  return {
    manifest: { files: [] },
    day: JUL9.day,
    reports: JUL9.reports,
    radarGeo: JUL9.radarGeo,
    radarBox: JUL9.radarBox,
    outlook: JUL9.outlook,
    outlookValid: JUL9.outlookValid,
    stored: [-97.05, 43.35, -96.45, 43.75],
    aerial: null,
    checked: JUL9.checked,
    aerialDates: [],
    days: DAYS,
    unavailableDays: [],
    hosts: { mapHost: host, uiHost: host },
  };
}

function board(hash = "", extra: Record<string, unknown> = {}): Logic {
  vi.stubGlobal("window", { location: { hash, pathname: "/__draft/Maps.dc.html", search: "" }, history: { state: null, replaceState: vi.fn() } });
  RT.mode = "live";
  RT.packs = { ...packs(), ...extra } as never;
  const L = new Live(boardProps(meta as never, {}));
  L._rtIndex = INDEX;
  return L;
}
const bag = (L: Logic) => patchBag(L, Maps.prototype.renderVals.call(L));
const VIEW = { center: [-96.75, 43.55], zoom: 13, band: 1, pointsInView: 3, bounds: { west: -96.95, south: 43.45, east: -96.6, north: 43.65 }, outsideStoredArea: false };

beforeAll(async () => {
  Maps = (await import("../../app/ui/legacy/Maps.logic")).default as unknown as LogicClass;
  meta = (await import("../../app/ui/generated/Maps")).meta as never;
  Live = liveMapsClass(Maps) as never;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the words and helpers", () => {
  it("joins labels and says days are off the map or out of the filter, as the pinned messages do", () => {
    expect(joinWords(["A"])).toBe("A");
    expect(joinWords(["A", "B", "C"])).toBe("A, B and C");
    expect(offTheMap(["Wed Jul 9, 2025"])).toBe("Wed Jul 9, 2025 is off the map.");
    expect(offTheMap(["Tue Aug 5, 2025", "Wed Jul 9, 2025"])).toBe("Tue Aug 5, 2025 and Wed Jul 9, 2025 are off the map.");
    expect(notInFilter(["Mon Jul 28, 2025"])).toBe("Mon Jul 28, 2025 is not in this filter, so it was taken off the map.");
    expect(unpackedDayLine("2026-11-13", "Wed Jul 9, 2025")).toBe("Fri Nov 13, 2026 is not packed in this draft, so the sample day Wed Jul 9, 2025 is on the map instead.");
  });

  it("words a link's days that are not on the map, the sample line per day, and the calendar's place", () => {
    expect(unavailableLine(["2025-09-16"])).toBe("Storm data for Tue Sep 16, 2025 is unavailable right now. That is not the same as no storms.");
    expect(askedLine(["2026-11-13"], [], "Wed Jul 9, 2025")).toBe(notPackedLine(["2026-11-13"], "Wed Jul 9, 2025"));
    expect(askedLine([], ["2025-09-16", "2025-08-05"], "Wed Jul 9, 2025")).toBe("Storm data for Tue Sep 16, 2025 and Tue Aug 5, 2025 is unavailable right now. That is not the same as no storms. The sample day Wed Jul 9, 2025 is on the map instead.");
    expect(sampleLine([{ label: "Jul 9, 2025", reports: true, radar: true }])).toBe("A sample day: real reports and radar for Jul 9, 2025, packed for this draft.");
    expect(sampleLine([{ label: "A", reports: true, radar: true }, { label: "B", reports: true, radar: false }, { label: "C", reports: false, radar: true }, { label: "D", reports: true, radar: true }])).toBe("Sample days: real reports and radar for A and D; real reports for B; real radar for C, packed for this draft.");
    // Under its button where the dialog fits; moved up by its own height where it would run off; at the top when taller.
    expect(calendarTop(100, 442, 900)).toBe(100);
    expect(calendarTop(458, 468, 900)).toBe(424);
    expect(calendarTop(198, 486, 640)).toBe(146);
    expect(calendarTop(458, 1000, 900)).toBe(8);
  });

  it("never says no storm or no hail for the radar-only day", () => {
    for (const t of [noReportLine(null), noReportLine("Mon Apr 28, 2025")]) {
      expect(t).toMatch(/^No storm report is stored for .+\. That is not the same as no storms or no hail\.$/);
    }
  });

  it("tags each day by its short date, with the year when the days span years", () => {
    expect(dayTags(["2025-07-09", "2025-08-05"])).toEqual({ "2025-07-09": "Jul 9", "2025-08-05": "Aug 5" });
    expect(dayTags(["2024-07-29", "2025-07-28"])).toEqual({ "2024-07-29": "Jul 29, 2024", "2025-07-28": "Jul 28, 2025" });
  });

  it("reads and writes the address: one day (pinned) or several in the order they went on", () => {
    expect(stormsInHash("#storms=2025-07-09")).toEqual({ storms: true, days: ["2025-07-09"] });
    expect(stormsInHash("#storms=2025-08-05,2025-07-09")).toEqual({ storms: true, days: ["2025-08-05", "2025-07-09"] });
    expect(stormsInHash("#storms=2025-02-30,nope,2025-07-09,2025-07-09")).toEqual({ storms: true, days: ["2025-07-09"] });
    expect(stormsInHash("#storms=")).toEqual({ storms: true, days: [] });
    expect(stormsInHash("#property=P-1001")).toEqual({ storms: false, days: [] });
    // A malformed escape never throws (the board is built from it): the bad parts are dropped.
    expect(stormsInHash("#storms=%E0%A4%A")).toEqual({ storms: true, days: [] });
    expect(stormsInHash("#storms=2025-07-09%")).toEqual({ storms: true, days: [] });
    expect(stormsInHash("#storms=2025-07-09,%E0%A4%A")).toEqual({ storms: true, days: ["2025-07-09"] });
    expect(stormsInHash("#storms=2025-07-09%2C2025-08-05")).toEqual({ storms: true, days: ["2025-07-09", "2025-08-05"] });
    expect(hashWithStorms("#storms=2026-11-13", ["2025-07-09"])).toBe("#storms=2025-07-09");
    expect(hashWithStorms("", ["2025-08-05", "2025-07-09"])).toBe("#storms=2025-08-05,2025-07-09");
    expect(hashWithStorms("#property=P-1001", ["2025-07-09"])).toBe("#property=P-1001&storms=2025-07-09");
    expect(hashWithStorms("#storms=2025-07-09", [])).toBe("#storms=");
  });

  it("lays out a month Sunday first and opens on the day on the map or the newest stored month", () => {
    const w = monthWeeks("2025-07");
    expect(w[0]).toEqual([null, null, "2025-07-01", "2025-07-02", "2025-07-03", "2025-07-04", "2025-07-05"]);
    expect(w.every((r) => r.length === 7)).toBe(true);
    expect(w.flat().filter(Boolean)).toHaveLength(31);
    const dates = DAYS.map((d) => d.day.date);
    expect(storedMonths(dates)).toEqual(["2025-04", "2025-07", "2025-08"]);
    expect(openMonth(dates, null)).toBe("2025-08");
    expect(openMonth(dates, "2025-04-28")).toBe("2025-04");
  });

  it("applies the pinned Period rule only to say when the tile would hide a packed day", () => {
    expect(periodKeeps("2025-07-09", "12 months", "Saturday Nov 14 2026")).toBe(false);
    expect(periodKeeps("2025-07-09", "5 years", "Saturday Nov 14 2026")).toBe(true);
    expect(periodKeeps("2026-11-13", "30 days", "Saturday Nov 14 2026")).toBe(true);
  });
});

describe("the radar of several days (S2)", () => {
  const cells = (r: ReturnType<typeof radarForDays>) => (r.geo?.bands.features ?? []).map((f: any) => [f.properties.band, f.properties.days, f.properties.dayTag ?? null, f.properties.cells]);

  it("gives each cell its highest estimate and the day it came from, ties named, −1 neither drawn nor unknown", () => {
    const r = radarForDays([JUL9, AUG5]);
    // Cell 0: 10 (Jul 9) and 40 (Aug 5); cell 1: 30 and 30, a tie; cell 2: −1 and −3; cell 3: 60 (Jul 9) and 5.
    // 30 and 40 mm are in the 1 in to under 2 in band, 60 mm in 2 in and larger.
    expect(cells(r)).toEqual([
      [1, ["2025-07-09", "2025-08-05"], "Jul 9 and Aug 5", 1],
      [1, ["2025-08-05"], "Aug 5", 1],
      [2, ["2025-07-09"], "Jul 9", 1],
    ]);
    // The −3 on Aug 5 is unknown for Aug 5 only; Jul 9's −1 there is not unknown.
    expect(r.geo?.noCoverage.features.map((f: any) => f.properties.days)).toEqual([["2025-08-05"]]);
    expect(r.unknownDays).toEqual(["2025-08-05"]);
    expect(r.missingDays).toEqual([]);
  });

  it("names a chosen day with no stored grid once, as unknown, and never drops it from the maximum", () => {
    const r = radarForDays([JUL28, JUL9]);
    expect(r.missingDays).toEqual(["2025-07-28"]);
    expect(cells(r).map((c) => c[1])).toEqual([["2025-07-09"], ["2025-07-09"], ["2025-07-09"]]);
    expect(radarForDays([JUL28]).geo).toBeNull();
    expect(radarForDays([JUL28]).missingDays).toEqual(["2025-07-28"]);
  });

  it("reads one day's grid through the same rule, with no day labels", () => {
    const r = radarForDays([JUL9]);
    expect(cells(r)).toEqual([[0, ["2025-07-09"], null, 1], [1, ["2025-07-09"], null, 1], [2, ["2025-07-09"], null, 1]]);
    expect(r.geo?.noCoverage.features).toEqual([]);
  });
});

describe("the building card's storm lines (S0g, S2)", () => {
  it("lists the reports within 3 km, then each chosen day's band or its own line, then the caution", () => {
    // At cell 2 (west, south): Jul 9 −1, Aug 5 −3, Jul 28 no grid.
    const at: [number, number] = [-96.75, 43.54];
    const lines = cardStormLines(at, [AUG5, JUL28, JUL9], { Hail: true, Wind: true, Tornado: true }, "Any size");
    expect(lines).toEqual([
      "Wed Jul 9, 2025 · Wind, 63 mph · within 1 km",
      "Wed Jul 9, 2025 · Hail, 1.25 in reported · within 3 km",
      "Mon Jul 28, 2025 · Wind, speed unknown · within 3 km",
      noRadarEstimateFor("2025-08-05") + ".",
      noRadarEstimateFor("2025-07-28") + ".",
      "No radar hail estimate at this spot on Wed Jul 9, 2025.",
      "A reason to look, not proof that any roof was damaged.",
    ]);
    // At cell 3 (east, south): a band for each day with a grid.
    const east = cardStormLines([-96.74, 43.54], [AUG5, JUL9], { Hail: false, Wind: false, Tornado: true }, "Any size");
    expect(east).toEqual([
      "No storm report within 3 km.",
      "Radar hail estimate at this spot on Tue Aug 5, 2025: under 1 in.",
      "Radar hail estimate at this spot on Wed Jul 9, 2025: 2 in and larger.",
      "A reason to look, not proof that any roof was damaged.",
    ]);
  });
});

describe("the filter by storm (S4)", () => {
  it("keeps the points within 0.5, 1 or 3 km of the reports, on the sphere", () => {
    const reps = JUL9.reports.filter((r: StormPoint) => r.kind === "hail");
    expect([...nearKeep(INDEX, reps, 0.5).keep]).toEqual([1, 0, 0, 0]);
    expect(nearKeep(INDEX, reps, 1).count).toBe(2);
    expect(nearKeep(INDEX, reps, 3).count).toBe(3);
    expect(nearKeep(INDEX, [], 3).count).toBe(0);
    expect(nearLines(["Jul 9"], [], "1 km", 2)).toEqual(["Near the Jul 9 reports, 1 km: 2 residential buildings."]);
    expect(nearLines([], ["Mon Apr 28, 2025"], "1 km", 0)).toEqual(["Mon Apr 28, 2025: the report points for this day are not on the map, so no building is selected."]);
  });
});

describe("the Storms tab on the board", () => {
  it("lists every packed day under its own date, the radar-only day under Hail and Any size only", () => {
    const L = board();
    const all = { pgKinds: { Hail: true, Wind: true, Tornado: true }, pgSize: "Any size", pgPer: "30 days" };
    expect(L.pgDayList(all).map((d: { date: string }) => d.date)).toEqual(["2025-08-05", "2025-07-28", "2025-07-09", "2025-04-28"]);
    expect(L.pgDayList({ ...all, pgSize: "1 in or more" }).map((d: { date: string }) => d.date)).toEqual(["2025-08-05", "2025-07-28", "2025-07-09"]);
    expect(L.pgDayList({ ...all, pgKinds: { Hail: false, Wind: true, Tornado: false } }).map((d: { date: string }) => d.date)).toEqual(["2025-07-28", "2025-07-09"]);
    expect(dayShows(APR28.day, { Hail: true }, "Any size")).toBe(true);
    const v = bag(L);
    expect(v.pgDayRows.map((r: { title: string }) => r.title)).toEqual(["Storm day Tue Aug 5, 2025 (sample day)", "Storm day Mon Jul 28, 2025 (sample day)", "Storm day Wed Jul 9, 2025 (sample day)", "Storm day Mon Apr 28, 2025 (sample day)"]);
    expect(v.pgDayRows[3].line).toBe("no storm report stored · radar estimate stored");
    expect(v.pgDayRows[1].line).toBe("1 wind · no radar estimate stored");
    // The Period tile is not applied to packed days, and a note says so while it would hide one.
    expect(v.rtStorm.periodNote).toBe(PERIOD_NOTE);
    L.setState({ pgPer: "5 years" });
    expect(bag(L).rtStorm.periodNote).toBe("");
  });

  it("puts one day on the map by default: a second pick replaces it, and a press takes it off", () => {
    const L = board();
    L.pgDaySet("2025-07-09");
    L.pgDaySet("2025-08-05");
    expect(L.rtChosen().map((p: DayPack) => p.day.date)).toEqual(["2025-08-05"]);
    L.pgDaySet("2025-08-05");
    expect(L.state.pgDay).toBeNull();
    expect(L.state.pgMsg).toBe("Tue Aug 5, 2025 is off the map.");
  });

  it("puts several days on the map by opt-in, takes one off alone, and keeps the last one when the opt-in ends", () => {
    const L = board();
    L.setState({ rtView: VIEW });
    L.pgDaySet("2025-07-09");
    L.rtMultiTog();
    L.pgDaySet("2025-08-05");
    L.pgDaySet("2025-07-28");
    expect(L.rtChosen().map((p: DayPack) => p.day.date)).toEqual(["2025-07-09", "2025-08-05", "2025-07-28"]);
    const v = bag(L);
    expect(v.pgDayRows.filter((r: { on: string }) => r.on === "true")).toHaveLength(3);
    expect(v.pgOn.label).toBe("Tue Aug 5, 2025, Mon Jul 28, 2025 and Wed Jul 9, 2025");
    expect(v.pgOn.lines.map((l: { t: string }) => l.t)).toEqual([
      "No radar estimate for Mon Jul 28, 2025.",
      // Aug 5's −3 cell: named with the cross-hatch the map draws there.
      "No radar estimate for Tue Aug 5, 2025 where the map is cross-hatched.",
      "A reason to look, not proof that any roof was damaged.",
      // A lead keeps one storm day (W10): the one put on the map last.
      "A lead placed now gets the storm day Mon Jul 28, 2025.",
      // Jul 28 has no grid: its reports are named, never radar it does not have.
      "Sample days: real reports and radar for Aug 5, 2025 and Jul 9, 2025; real reports for Jul 28, 2025, packed for this draft.",
    ]);
    expect(v.pgOn.stat).toContain("No radar estimate for Tue Aug 5, 2025 where the map is cross-hatched.");
    expect(v.pgOn.stat).toContain("Radar hail estimates are shaded in three size bands: the highest of the days shown, each labelled with its day.");
    expect(v.pgOn.stat).toContain("No radar estimate for Mon Jul 28, 2025.");
    const key = v.pgOn.key.map((k: { t: string }) => k.t);
    expect(key).toContain(STORM_KEY.radar);
    expect(key).toContain(RADAR_HIGHEST);
    expect(key).toContain(noRadarEstimateFor("2025-07-28"));
    // The day with unknown cells has the cross-hatch's own swatch, never the outside hatch's.
    expect(v.pgOn.key.find((k: { t: string }) => k.t.startsWith(noRadarEstimateFor("2025-08-05")))).toEqual({ cls: "rt-oxk", s: "", t: "No radar estimate for Tue Aug 5, 2025 where the map is cross-hatched" });
    expect(v.pgOn.key.filter((k: { cls: string }) => k.cls === "rt-osk").map((k: { t: string }) => k.t)).toEqual([STORM_KEY.outsideStored]);
    // The cross-hatched areas carry their day for the map's labels.
    expect(L.rtRadar(L.rtChosen()).geo.noCoverage.features.map((f: any) => f.properties.dayTag)).toEqual(["Aug 5"]);
    expect(v.kitMap.legend.map((g: { t: string }) => g.t)).toContain("Radar hail, highest of the days shown: 2 in and larger");
    expect(v.kitMap.summary).toContain("the Aug 5, Jul 28 and Jul 9 storm reports as points, each labelled with its day");
    // K8: the radar maximum names only the days whose grid the map draws; each unknown day is said as the box says it.
    expect(v.kitMap.summary).toContain("the highest radar hail estimate of Aug 5 and Jul 9 in three size bands, each marked with its day");
    expect(v.kitMap.summary).toMatch(/\. No radar estimate for Mon Jul 28, 2025\. No radar estimate for Tue Aug 5, 2025 where the map is cross-hatched\.$/);
    // Each day's report points by the tiles, all on the map.
    expect(L.rtReps(L.state, L.rtChosen()).map((r: StormPoint) => [r.id, r.day])).toEqual([["h1", "2025-07-09"], ["w1", "2025-07-09"], ["h2", "2025-08-05"], ["w2", "2025-07-28"]]);
    // A row press takes its day off alone.
    L.pgDaySet("2025-08-05");
    expect(L.rtChosen().map((p: DayPack) => p.day.date)).toEqual(["2025-07-09", "2025-07-28"]);
    expect(L.state.pgMsg).toBe("Tue Aug 5, 2025 is off the map.");
    // The opt-in ends: the last day put on stays.
    L.rtMultiTog();
    expect(L.rtChosen().map((p: DayPack) => p.day.date)).toEqual(["2025-07-28"]);
    expect(L.state.pgMsg).toBe("Wed Jul 9, 2025 is off the map.");
  });

  it("takes each day the tiles hide off on its own, and Take it off the map takes every day off", () => {
    const L = board();
    L.rtMultiTog();
    for (const d of ["2025-07-09", "2025-08-05", "2025-07-28"]) L.pgDaySet(d);
    L.pgFilter({ pgKinds: { Hail: true, Wind: false, Tornado: true } });
    expect(L.rtChosen().map((p: DayPack) => p.day.date)).toEqual(["2025-07-09", "2025-08-05"]);
    expect(L.state.pgMsg).toBe("Mon Jul 28, 2025 is not in this filter, so it was taken off the map.");
    L.pgFilter({ pgKinds: { Hail: false, Wind: false, Tornado: true } });
    expect(L.rtChosen()).toEqual([]);
    expect(L.state.pgMsg).toBe("The storm days on the map are not in this filter, so they were taken off the map.");
    L.pgFilter({ pgKinds: { Hail: true, Wind: true, Tornado: true } });
    L.pgDaySet("2025-07-09");
    L.pgDaySet("2025-08-05");
    const v = bag(L);
    v.pgDayOff();
    expect(L.rtChosen()).toEqual([]);
    expect(L.state.pgMsg).toBe("Tue Aug 5, 2025 and Wed Jul 9, 2025 are off the map.");
  });

  it("says the radar-only day holds no storm report, never that it had no storm", () => {
    const L = board();
    L.setState({ rtView: VIEW });
    L.pgDaySet("2025-04-28");
    const v = bag(L);
    expect(v.pgOn.lines.map((l: { t: string }) => l.t)).toEqual([
      "No storm report is stored for this storm day. That is not the same as no storms or no hail.",
      "A reason to look, not proof that any roof was damaged.",
      "A sample day: real radar for Apr 28, 2025, packed for this draft.",
    ]);
    expect(v.pgOn.stat).toBe("Mon Apr 28, 2025: no storm report stored. Radar hail estimates are shaded in three size bands.");
    expect(v.pgOn.stat).not.toMatch(/no storm\b(?! report)|no hail/i);
  });

  it("round-trips the days on the map in the address, and opens the default day for the drawn Nov 13", () => {
    const several = board("#storms=2025-08-05,2025-07-09");
    expect(several.state).toMatchObject({ pgTab: "storms", pgDay: "2025-07-09", rtMulti: true, rtDays: ["2025-08-05", "2025-07-09"] });
    expect(several.rtChosen().map((p: DayPack) => p.day.date)).toEqual(["2025-08-05", "2025-07-09"]);
    const nov = board("#storms=2026-11-13");
    expect(nov.state.pgDay).toBe("2025-07-09");
    expect(nov.state.pgTab).toBe("storms");
    expect(nov.state.pgMsg).toBe("Fri Nov 13, 2026 is not packed in this draft, so the sample day Wed Jul 9, 2025 is on the map instead.");
    nov.rtHashWrite();
    const w = (globalThis as unknown as { window: { history: { replaceState: ReturnType<typeof vi.fn> } } }).window;
    expect(w.history.replaceState).toHaveBeenLastCalledWith(null, "", "/__draft/Maps.dc.html#storms=2025-07-09");
    nov.rtMultiTog();
    nov.pgDaySet("2025-08-05");
    nov.rtHashWrite();
    expect(w.history.replaceState).toHaveBeenLastCalledWith(null, "", "/__draft/Maps.dc.html#storms=2025-07-09,2025-08-05");
    // A packed and an unpacked day on load: the packed one goes on, and the line names the one left out.
    const mixed = board("#storms=2026-11-13,2025-08-05");
    expect(mixed.state.pgDay).toBe("2025-08-05");
    expect(mixed.state.pgMsg).toBe("Fri Nov 13, 2026 is not packed in this draft.");
    // No storms= part and no day on the map: the address is left alone.
    const plain = board("");
    plain.rtHashWrite();
    expect((globalThis as any).window.history.replaceState).not.toHaveBeenCalled();
  });

  it("follows a link while the page is open: the link's days replace the set, and the address names them", () => {
    // A browser: hashchange listeners in their order, the board's commit (its address write) after each one, and
    // replaceState changing location.hash.
    const listeners: Array<(e: unknown) => void> = [];
    const loc = { hash: "#storms=2025-08-05,2025-07-09", pathname: "/__draft/Maps.dc.html", search: "" };
    const replaceState = vi.fn((_s: unknown, _t: string, url: string) => {
      loc.hash = url.slice(url.indexOf("#"));
    });
    vi.stubGlobal("window", { location: loc, history: { state: null, replaceState }, addEventListener: (t: string, f: (e: unknown) => void) => t === "hashchange" && listeners.push(f), removeEventListener() {} });
    RT.mode = "live";
    RT.packs = packs() as never;
    const L = new Live(boardProps(meta as never, {}));
    L._rtIndex = INDEX;
    L.pgMount();
    // The board draws (and writes its address) only after a listener changed its state, as React does.
    const follow = (hash: string) => {
      loc.hash = hash;
      for (const f of [...listeners]) {
        const before = L.state;
        f({ newURL: "http://x/__draft/Maps.dc.html" + hash });
        if (L.state !== before) L.rtHashWrite();
      }
    };
    const on = () => L.rtChosen().map((p: DayPack) => p.day.date);
    L.rtHashWrite();
    expect(on()).toEqual(["2025-08-05", "2025-07-09"]);
    // Several days on, then a link to one day: that day alone, the opt-in kept.
    follow("#storms=2025-07-28");
    expect(on()).toEqual(["2025-07-28"]);
    expect(L.state.rtMulti).toBe(true);
    expect(loc.hash).toBe("#storms=2025-07-28");
    // A two-day link opens both, with the opt-in on.
    L.setState({ rtMulti: false, rtDays: [] });
    follow("#storms=2025-08-05,2025-07-09");
    expect(on()).toEqual(["2025-08-05", "2025-07-09"]);
    expect(L.state.rtMulti).toBe(true);
    expect(loc.hash).toBe("#storms=2025-08-05,2025-07-09");
    // The drawn Nov 13 link (the bell, Settings, a lead): the default day, and the line says why.
    follow("#storms=2026-11-13");
    expect(on()).toEqual(["2025-07-09"]);
    expect(L.state.pgMsg).toBe("Fri Nov 13, 2026 is not packed in this draft, so the sample day Wed Jul 9, 2025 is on the map instead.");
    expect(loc.hash).toBe("#storms=2025-07-09");
    // A link with no storms= part: the day stays on, and the address names it again.
    follow("#nothing");
    expect(on()).toEqual(["2025-07-09"]);
    expect(loc.hash).toBe("#nothing&storms=2025-07-09");
    // A packed and an unpacked day: the packed one goes on, and the line names the one left out.
    L.setState({ rtMulti: false, rtDays: [] });
    follow("#storms=2026-11-13,2025-08-05");
    expect(on()).toEqual(["2025-08-05"]);
    expect(L.state.pgMsg).toBe("Fri Nov 13, 2026 is not packed in this draft.");
    expect(loc.hash).toBe("#storms=2025-08-05");
  });

  it("opens the calendar on the day on the map, marks only stored days, and keeps a hidden day off the map", () => {
    const L = board();
    L.pgDaySet("2025-07-09");
    L.rtCalOpen();
    expect(L.state.rtCal).toBe("2025-07");
    const cal = bag(L).rtStorm.cal;
    expect(cal.title).toBe("July 2025");
    expect(Object.keys(cal.days)).toEqual(["2025-08-05", "2025-07-28", "2025-07-09", "2025-04-28"]);
    expect(cal.prev).toBe("2025-04");
    expect(cal.next).toBe("2025-08");
    expect(cal.days["2025-07-09"]).toMatchObject({ mark: "reports", on: true, shows: true, aria: "Wed Jul 9, 2025: 1 hail (largest 1.25 in reported), 1 wind, radar estimate stored, on the map" });
    expect(cal.days["2025-04-28"]).toMatchObject({ mark: "radar", aria: "Mon Apr 28, 2025: no storm report stored, radar estimate stored" });
    // One day: a pick replaces the day on the map and closes the calendar.
    L.rtCalPick("2025-07-28");
    expect(L.state.pgDay).toBe("2025-07-28");
    expect(L.state.rtCal).toBeNull();
    // A day the tiles hide is not put on the map; the tiles are not changed.
    L.setState({ pgKinds: { Hail: false, Wind: true, Tornado: false } });
    L.rtCalOpen();
    L.rtCalPick("2025-08-05");
    expect(L.state.pgDay).toBe("2025-07-28");
    expect(L.state.rtCalMsg).toBe("Tue Aug 5, 2025 is not in this filter, so it was not put on the map.");
    expect(calDays(DAYS, [], (d) => dayShows(d, { Wind: true }, "Any size")).get("2025-08-05")?.aria).toMatch(/, not in this filter$/);
    // A day with no report and no radar estimate stored (a radar file that did not read) is not offered at all.
    const empty = packedDay("2025-04-28", storms("2025-04-28", []), null, CHECKED, false);
    expect(calDays([empty, JUL9], [], () => true).has("2025-04-28")).toBe(false);
    // Esc closes the calendar first, wherever the focus sits, and nothing after it sees the key.
    const e = { key: "Escape", preventDefault: vi.fn(), stopPropagation: vi.fn() };
    L.rtKey(e);
    expect(L.state.rtCal).toBeNull();
    expect(e.preventDefault).toHaveBeenCalled();
    expect(e.stopPropagation).toHaveBeenCalled();
  });

  it("keeps the day on the map when the calendar's pick is that day, and says a several-days pick once, in the calendar", () => {
    const L = board();
    L.pgDaySet("2025-07-09");
    L.rtCalOpen();
    // One day: Enter on the focused day (the day on the map) keeps it there and closes the calendar.
    L.rtCalPick("2025-07-09");
    expect(L.rtChosen().map((p: DayPack) => p.day.date)).toEqual(["2025-07-09"]);
    expect(L.state.rtCal).toBeNull();
    expect(L.state.pgMsg).toBe("");
    // Several days, from the calendar's own switch: a pick adds or takes off one day, said in the calendar only.
    L.rtCalOpen();
    const cal = bag(L).rtStorm.cal;
    expect(cal.multi).toBe(false);
    cal.multiTog();
    expect(L.state.rtMulti).toBe(true);
    L.rtCalPick("2025-08-05");
    expect(L.rtChosen().map((p: DayPack) => p.day.date)).toEqual(["2025-07-09", "2025-08-05"]);
    L.rtCalPick("2025-07-09");
    expect(L.rtChosen().map((p: DayPack) => p.day.date)).toEqual(["2025-08-05"]);
    expect(L.state.rtCalMsg).toBe("Wed Jul 9, 2025 is off the map.");
    expect(L.state.pgMsg).toBe("");
    expect(bag(L).rtStorm.cal.msg).toBe("Wed Jul 9, 2025 is off the map.");
  });

  it("repeats a link's not-packed line under the map while its days stay on, and the focus goes on after Take it off", () => {
    const L = board("#storms=2026-11-13");
    L.setState({ rtView: VIEW });
    expect(bag(L).pgOn.stat).toMatch(/ Fri Nov 13, 2026 is not packed in this draft, so the sample day Wed Jul 9, 2025 is on the map instead\.$/);
    L.pgDaySet("2025-08-05");
    expect(bag(L).pgOn.stat).not.toMatch(/not packed/);
    expect(notPackedLine(["2026-11-13", "2026-11-14"])).toBe("Fri Nov 13, 2026 and Sat Nov 14, 2026 are not packed in this draft.");
    // "Take it off the map": the pinned focus target takes no focus, so "Pick a date…" takes it.
    const focus = vi.spyOn(L, "pgFocusLater").mockImplementation(() => {});
    bag(L).pgDayOff();
    expect(L.rtChosen()).toEqual([]);
    expect(focus).toHaveBeenLastCalledWith("#rt-cal-b");
  });

  it("draws the controls with their names said once, and live regions there before their words", () => {
    const L = board();
    L.pgDaySet("2025-07-09");
    const html = (n: unknown) => renderToStaticMarkup(createElement(Fragment, null, n as never));
    let v = bag(L);
    // Closed: "Pick a date…" names no dialog that is not there.
    expect(html(pickerView(v))).not.toContain("aria-controls");
    expect(html(periodView(v))).toBe('<p class="kit-p kit-muted">Period does not filter these sample days: each is listed under its own date.</p>');
    // The filter by storm: no region named as its switch is, and its status region drawn while off.
    const near = html(nearView(v));
    expect(near).not.toMatch(/aria-label="Only near the chosen storm days"/);
    expect(near).toContain('<div class="rt-nearl" role="status"></div>');
    L.rtCalOpen();
    v = bag(L);
    expect(html(pickerView(v))).toContain('aria-controls="rt-cal"');
    const cal = html(calView(v));
    // The months: the visible text starts the name.
    // (A no-break space keeps the arrow apart from the month in the button's flex box.)
    expect(cal).toContain('aria-label="Apr 2025: show April 2025"><span aria-hidden="true">‹\u00a0</span>Apr 2025</button>');
    expect(cal).toContain('aria-label="Aug 2025: show August 2025">Aug 2025<span aria-hidden="true">\u00a0›</span></button>');
    // The opt-in inside the calendar, and the key's dashed day.
    expect(cal).toContain('id="rt-cal-multi"');
    expect(cal).toContain("Storm days on the map (pick several)");
    expect(cal).toContain("Not in this filter");
    // The calendar's message line is there, empty.
    expect(cal).toMatch(/<p class="kit-p rt-calmsg" role="status"><\/p>/);
  });

  it("reads every chosen day as unknown at the spot too when their grids do not line up (none is resampled)", () => {
    const L = board();
    // Sep 16's grid is one cell further west: the days cannot be merged cell by cell.
    const SEP16 = packedDay("2025-09-16", storms("2025-09-16", []), { ...grid("2025-09-16", [50, 50, 50, 50]), west: -96.76, east: -96.75 }, CHECKED, false);
    (RT.packs as any).days = [SEP16, ...DAYS];
    L.setState({ rtView: VIEW, rtMode: "ready" });
    L.rtMultiTog();
    L.pgDaySet("2025-07-09");
    L.pgDaySet("2025-09-16");
    L.setState({ rtCard: { kind: "building", id: 0 } });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const v = bag(L);
    warn.mockRestore();
    expect(v.pgOn.stat).toContain("No radar estimate for Tue Sep 16, 2025.");
    expect(v.pgOn.stat).toContain("No radar estimate for Wed Jul 9, 2025.");
    // The card says the same as the status line, never a band from one grid alone.
    expect(v.rt.card.storms.filter((t: string) => /radar/i.test(t))).toEqual(["No radar estimate for Tue Sep 16, 2025.", "No radar estimate for Wed Jul 9, 2025."]);
  });

  it("keeps only the buildings near the shown reports while the filter is on, and says so", () => {
    const L = board();
    L.setState({ rtView: VIEW });
    L.pgDaySet("2025-07-09");
    expect(bag(L).rtStorm.near).toMatchObject({ on: false, lines: [] });
    L.setState({ rtNear: true });
    let v = bag(L);
    // Within 1 km of the Jul 9 hail (43.55, −96.75) or wind (43.545, −96.745) report: the first two points.
    expect(v.rtStorm.near.lines).toEqual(["Near the Jul 9 reports, 1 km: 2 residential buildings."]);
    expect(v.pgOn.stat).toMatch(/ Only buildings within 1 km of these reports are drawn as dots\.$/);
    expect(v.kitMap.summary).toContain("2 residential buildings from the public index within 1 km of the storm reports");
    L.setState({ rtNearKm: "3 km" });
    v = bag(L);
    expect(v.rtStorm.near.lines).toEqual(["Near the Jul 9 reports, 3 km: 3 residential buildings."]);
    // The radar-only day: no report point, so no building is near one.
    L.pgDaySet("2025-04-28");
    v = bag(L);
    expect(v.rtStorm.near.lines).toEqual(["Mon Apr 28, 2025: no storm report is stored, so this filter keeps no building near it."]);
    expect(v.pgOn.stat).toMatch(/No building is drawn as a dot: no storm report is stored for Mon Apr 28, 2025\.$/);
    // No building count measured from reports that do not exist.
    expect(v.kitMap.summary).not.toMatch(/residential buildings/);
    // Reports the tiles hide are still said as not on the map.
    expect(nearLines([], ["Wed Jul 9, 2025"], "1 km", 0)).toEqual(["Wed Jul 9, 2025: the report points for this day are not on the map, so no building is selected."]);
  });

  // ---- The adversarial check's findings (2026-11-29) ----

  it("names in the map's summary and the sample line only what each chosen day holds on the map", () => {
    const L = board();
    L.setState({ rtView: VIEW });
    L.rtMultiTog();
    L.pgDaySet("2025-07-09");
    L.pgDaySet("2025-04-28");
    const v = bag(L);
    // The radar-only day is in the radar maximum, never among the storm reports.
    expect(v.kitMap.summary).toContain("the highest radar hail estimate of Jul 9 and Apr 28 in three size bands, each marked with its day");
    expect(v.kitMap.summary).toContain("the Jul 9 storm reports as points, each labelled with its day");
    expect(v.kitMap.summary).not.toContain("Apr 28 storm reports");
    expect(v.pgOn.lines.map((l: { t: string }) => l.t)).toContain("Sample days: real reports and radar for Jul 9, 2025; real radar for Apr 28, 2025, packed for this draft.");
    // A day whose grid did not read (Jul 28): named unknown, never folded into the maximum.
    L.pgDaySet("2025-04-28");
    L.pgDaySet("2025-07-28");
    const w = bag(L);
    expect(w.kitMap.summary).toContain("the Jul 9 radar hail estimate in three size bands");
    expect(w.kitMap.summary).not.toMatch(/estimate of [^.]*Jul 28/);
    expect(w.kitMap.summary).toMatch(/\. No radar estimate for Mon Jul 28, 2025\.$/);
    expect(w.pgOn.lines.map((l: { t: string }) => l.t)).toContain("Sample days: real reports for Jul 28, 2025; real reports and radar for Jul 9, 2025, packed for this draft.");
    // With the radar layer off, the summary says nothing of radar.
    L.setState({ pgLay: { ...L.state.pgLay, radar: false } });
    expect(bag(L).kitMap.summary).not.toMatch(/radar/i);
    // One day alone with no grid: the same line.
    const one = board();
    one.pgDaySet("2025-07-28");
    expect(bag(one).kitMap.summary).toMatch(/\. No radar estimate for Mon Jul 28, 2025\.$/);
    expect(bag(one).pgOn.lines.map((l: { t: string }) => l.t)).toContain("A sample day: real reports for Jul 28, 2025, packed for this draft.");
  });

  it("ends a link's not-packed line when the person changes the days on the map, so it never comes back", () => {
    // One day: off, then on again by hand.
    const L = board("#storms=2026-11-13");
    L.setState({ rtView: VIEW });
    expect(bag(L).pgOn.stat).toMatch(/not packed in this draft/);
    L.pgDaySet("2025-07-09");
    L.pgDaySet("2025-07-09");
    expect(L.rtChosen().map((p: DayPack) => p.day.date)).toEqual(["2025-07-09"]);
    expect(bag(L).pgOn.stat).not.toMatch(/not packed/);
    expect(L.state.pgMsg).toBe("");
    // Several days: another day put on and taken off again.
    const M = board("#storms=2026-11-13,2025-08-05");
    M.setState({ rtView: VIEW });
    expect(bag(M).pgOn.stat).toMatch(/Fri Nov 13, 2026 is not packed in this draft\./);
    M.rtMultiTog();
    expect(bag(M).pgOn.stat).toMatch(/not packed/);
    M.pgDaySet("2025-07-09");
    M.pgDaySet("2025-07-09");
    expect(M.rtChosen().map((p: DayPack) => p.day.date)).toEqual(["2025-08-05"]);
    expect(bag(M).pgOn.stat).not.toMatch(/not packed/);
    // A tile change that keeps the day, or a press of the opt-in that keeps the same day, leaves the line.
    const T = board("#storms=2026-11-13");
    T.setState({ rtView: VIEW });
    T.pgFilter({ pgKinds: { Hail: true, Wind: true, Tornado: false } });
    T.rtMultiTog();
    expect(bag(T).pgOn.stat).toMatch(/not packed/);
  });

  it("reads a link to a packed day whose files did not read as unavailable, never as not packed", () => {
    // Sep 16 is listed in the pack but its file did not read (unavailableDays).
    const L = board("#storms=2025-09-16", { unavailableDays: ["2025-09-16"] });
    L.setState({ rtView: VIEW });
    expect(L.state.pgDay).toBe("2025-07-09");
    expect(L.state.pgMsg).toBe("Storm data for Tue Sep 16, 2025 is unavailable right now. That is not the same as no storms. The sample day Wed Jul 9, 2025 is on the map instead.");
    expect(bag(L).pgOn.stat).toMatch(/Storm data for Tue Sep 16, 2025 is unavailable right now\./);
    expect(bag(L).pgOn.stat).not.toMatch(/not packed/);
    // A packed day, an unavailable one and one the draft does not hold.
    const M = board("#storms=2026-11-13,2025-09-16,2025-08-05", { unavailableDays: ["2025-09-16"] });
    expect(M.state.pgDay).toBe("2025-08-05");
    expect(M.state.pgMsg).toBe("Fri Nov 13, 2026 is not packed in this draft. Storm data for Tue Sep 16, 2025 is unavailable right now. That is not the same as no storms.");
    // A day the draft does not hold still reads as before.
    expect(board("#storms=2026-11-13", { unavailableDays: ["2025-09-16"] }).state.pgMsg).toBe("Fri Nov 13, 2026 is not packed in this draft, so the sample day Wed Jul 9, 2025 is on the map instead.");
  });

  it("says the several-days switch's message in the calendar while it is open, never behind the dialog", () => {
    const L = board();
    L.pgDaySet("2025-07-09");
    L.rtMultiTog();
    L.pgDaySet("2025-08-05");
    L.rtCalOpen();
    bag(L).rtStorm.cal.multiTog();
    expect(L.rtChosen().map((p: DayPack) => p.day.date)).toEqual(["2025-08-05"]);
    expect(L.state.rtCalMsg).toBe("Wed Jul 9, 2025 is off the map.");
    expect(L.state.pgMsg).toBe("");
    expect(bag(L).rtStorm.cal.msg).toBe("Wed Jul 9, 2025 is off the map.");
    // On again inside the calendar: nothing to say, and the pinned line stays empty.
    bag(L).rtStorm.cal.multiTog();
    expect(L.state.rtMulti).toBe(true);
    expect(L.state.rtCalMsg).toBe("");
    expect(L.state.pgMsg).toBe("");
    // With the calendar closed, the switch beside the list says it in the pinned line, as before.
    L.rtCalClose(false);
    L.pgDaySet("2025-07-09");
    L.rtMultiTog();
    expect(L.state.pgMsg).toBe("Tue Aug 5, 2025 is off the map.");
  });
});
