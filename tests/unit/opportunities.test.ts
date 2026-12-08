// Storm opportunity leads (Carson, 2026-11-29, decision register part G; app/map/opportunities.ts), on synthetic points
// only: the rule (1 km of a hail report of 1 in or more or a wind report of 58 mph or more, or radar hail of 1 in or
// more), unknown sizes never counted, Do not knock and open jobs making no row, one row per building per day, computing
// again changing nothing, and the words, which never claim damage.
import { describe, expect, it } from "vitest";

import { encodeBuildings, decodeBuildings } from "../../app/map/pack";
import {
  dayCountLine, groupOpportunities, groupTitle, inBounds, jobStormNote, kmWords, leftOutLines, mergeOpportunities, OPPORTUNITY_CAUTION, OPPORTUNITY_RULE, opportunityLine, qualifyingReports, reasonWords, stormOpportunities, unknownLines,
  type StormOpportunity,
} from "../../app/map/opportunities";
import { RADAR_STEPS_IN, WIND_MARK_MPH, type StormPoint } from "../../app/map/storm-day";

const DAY = "2025-07-09";
/** A point `m` metres north of (43.55, -96.73). */
const north = (m: number): [number, number] => [-96.73, 43.55 + m / 111_195];
/** A point `m` metres east of (43.55, -96.60). */
const east = (m: number): [number, number] => [-96.6 + m / (111_195 * Math.cos((43.55 * Math.PI) / 180)), 43.55];

const REPORTS: StormPoint[] = [
  { id: "h-big", kind: "hail", magnitude: 1.75, lat: 43.55, lon: -96.73, time: "2025-07-10T01:00:00Z", place: "Synthetic A" },
  { id: "h-small", kind: "hail", magnitude: 0.75, lat: 43.45, lon: -96.73, time: "2025-07-10T01:05:00Z", place: "Synthetic B" },
  { id: "h-unk", kind: "hail", magnitude: null, lat: 43.4, lon: -96.73, time: "2025-07-10T01:10:00Z", place: "Synthetic C" },
  { id: "w-60", kind: "wind", magnitude: 60, lat: 43.55, lon: -96.6, time: "2025-07-10T01:15:00Z", place: "Synthetic D" },
  { id: "w-50", kind: "wind", magnitude: 50, lat: 43.35, lon: -96.73, time: "2025-07-10T01:20:00Z", place: "Synthetic E" },
  { id: "w-unk", kind: "wind", magnitude: null, lat: 43.3, lon: -96.73, time: "2025-07-10T01:25:00Z", place: "Synthetic F" },
  { id: "t-1", kind: "tornado", magnitude: null, lat: 43.55, lon: -96.5, time: "2025-07-10T01:30:00Z", place: "Synthetic G" },
];

// 0: 500 m from the 1.75 in hail; 1: 1.5 km from it; 2: 300 m from the 0.75 in hail; 3: on the size-unknown hail;
// 4: 400 m from the 60 mph wind; 5: on the 50 mph wind; 6: on the unknown-speed wind; 7: by the tornado only;
// 8, 9, 10, 11: in the radar grid's cells of 30 mm (1.18 in), 20 mm, -1 and -3; 12: 999 m from the 1.75 in hail.
const POINTS: Array<[number, number]> = [
  north(500), north(1500), [-96.73, 43.45 + 300 / 111_195], [-96.73, 43.4], east(400), [-96.73, 43.35], [-96.73, 43.3], [-96.5, 43.55],
  [-96.9, 43.7], [-96.89, 43.7], [-96.9, 43.69], [-96.89, 43.69], north(999),
];
const index = decodeBuildings(encodeBuildings(POINTS));
const RADAR = { west: -96.9, north: 43.7, nx: 2, ny: 2, dlon: 0.01, dlat: 0.01, units: "mm", values: [30, 20, -1, -3] };

const run = (extra = {}) => stormOpportunities({ day: DAY, index, reports: REPORTS, radar: RADAR, ...extra });
const ids = (rows: readonly StormOpportunity[]) => rows.map((r) => r.building);

describe("the opportunity rule (part G)", () => {
  it("is Carson's: 1 km, hail of STM-1 (1 in), wind of STM-3 (58 mph), radar hail of STM-1", () => {
    expect(OPPORTUNITY_RULE).toEqual({ km: 1, hailMinIn: 1, windMinMph: 58, radarMinIn: 1 });
    expect(OPPORTUNITY_RULE.hailMinIn).toBe(RADAR_STEPS_IN[0]);
    expect(OPPORTUNITY_RULE.windMinMph).toBe(WIND_MARK_MPH);
  });

  it("makes one row for each building near a qualifying report or under radar hail of 1 in or more, and none for the rest", () => {
    const d = run();
    expect(ids(d.rows).sort((a, b) => a - b)).toEqual([0, 4, 8, 12]);
    expect(d.counts).toEqual({ hail: 2, wind: 1, radar: 1, total: 4 });
    expect(d.rows.find((r) => r.building === 0)!.reasons).toEqual([{ kind: "hail", reportId: "h-big", inches: 1.75, distanceM: expect.closeTo(500, 0) }]);
    expect(d.rows.find((r) => r.building === 4)!.reasons[0]).toMatchObject({ kind: "wind", reportId: "w-60", mph: 60 });
    expect(d.rows.find((r) => r.building === 8)!.reasons).toEqual([{ kind: "radar", mm: 30, band: 1 }]);
  });

  it("never counts an unknown size or speed, and never reads it as small: it names those reports apart", () => {
    const d = run();
    expect(ids(d.rows)).not.toContain(3);
    expect(ids(d.rows)).not.toContain(6);
    expect(d.unknown.hail.map((r) => r.id)).toEqual(["h-unk"]);
    expect(d.unknown.wind.map((r) => r.id)).toEqual(["w-unk"]);
    const q = qualifyingReports(REPORTS);
    expect(q.hail.map((r) => r.id)).toEqual(["h-big"]);
    expect(q.wind.map((r) => r.id)).toEqual(["w-60"]);
  });

  it("never reads a radar cell of -1 or -3 as hail, nor one under 1 in, and needs no radar grid", () => {
    const d = run();
    for (const b of [9, 10, 11]) expect(ids(d.rows)).not.toContain(b);
    const none = run({ radar: null });
    expect(ids(none.rows)).not.toContain(8);
    expect(none.radarStored).toBe(false);
    expect(dayCountLine(none)).toContain("no radar estimate stored for this day");
  });

  it("makes no row for a Do-not-knock building: it is only counted", () => {
    const d = run({ doNotKnock: (b: number) => b === 0 });
    expect(ids(d.rows)).not.toContain(0);
    expect(d.leftOut.doNotKnock).toBe(1);
    expect(leftOutLines(d, { owner: true })).toContain("Left out: 1 Do not knock building.");
    expect(leftOutLines(d, { owner: false }).join(" ")).not.toContain("Do not knock");
  });

  it("makes no row for a building with an open job: its job gets a storm-day note instead", () => {
    const d = run({ openJobs: (b: number) => (b === 4 ? ["P-9001"] : null) });
    expect(ids(d.rows)).not.toContain(4);
    expect(d.leftOut.openJob).toEqual([{ building: 4, jobs: ["P-9001"], day: DAY, reasons: [expect.objectContaining({ kind: "wind", mph: 60 })] }]);
    expect(leftOutLines(d, { owner: false })).toEqual(["Left out: 1 building with an open job (P-9001). A storm-day note is on the job instead."]);
    const note = jobStormNote(d.leftOut.openJob[0]!);
    expect(note).toBe("Storm on Wed Jul 9, 2025 near here: a wind report of 60 mph placed within 0.4 km. Not an opportunity lead: this house has an open job.");
  });

  it("keeps a past customer's building, marked with its closed jobs", () => {
    const d = run({ pastJobs: (b: number) => (b === 0 ? ["P-9002"] : null) });
    expect(d.rows.find((r) => r.building === 0)!.pastJobs).toEqual(["P-9002"]);
  });

  it("orders the rows: reports nearest first, then radar only", () => {
    expect(ids(run().rows)).toEqual([4, 0, 12, 8]);
  });

  it("keeps one row per building per day, and computing again changes nothing (idempotent)", () => {
    const a = run();
    const b = run();
    expect(b).toEqual(a);
    expect(new Set(a.rows.map((r) => r.key)).size).toBe(a.rows.length);
    expect(a.rows.map((r) => r.key)).toContain(`${DAY}:0`);
    const store = new Map<string, StormOpportunity>();
    expect(mergeOpportunities(store, a)).toEqual({ added: 4, removed: 0 });
    expect(mergeOpportunities(store, b)).toEqual({ added: 0, removed: 0 });
    expect(store.size).toBe(4);
    // A second day on the same building is its own row.
    const other = stormOpportunities({ day: "2025-08-05", index, reports: REPORTS, radar: null });
    expect(mergeOpportunities(store, other)).toEqual({ added: other.rows.length, removed: 0 });
    expect(store.has("2025-08-05:0")).toBe(true);
  });

  // Code review 6 (2026-11-29): a merge only added or replaced rows, so a building marked Do not knock (or given an open
  // job) after the first merge stayed listed.
  it("removes a day's row that no longer qualifies when the day is merged again, and keeps a filed one", () => {
    const store = new Map<string, StormOpportunity>();
    mergeOpportunities(store, run());
    const other = stormOpportunities({ day: "2025-08-05", index, reports: REPORTS, radar: null });
    mergeOpportunities(store, other);
    const dnk = run({ doNotKnock: (b: number) => b === 0 });
    expect(mergeOpportunities(store, dnk)).toEqual({ added: 0, removed: 1 });
    expect(store.has(`${DAY}:0`)).toBe(false);
    // The other day's row on the same building is that day's own: untouched.
    expect(store.has("2025-08-05:0")).toBe(true);
    const job = run({ doNotKnock: (b: number) => b === 0, openJobs: (b: number) => (b === 4 ? ["P-9001"] : null) });
    expect(mergeOpportunities(store, job)).toEqual({ added: 0, removed: 1 });
    expect(store.has(`${DAY}:4`)).toBe(false);
    // A filed row stays, whatever the recompute says; merging the same day again changes nothing.
    const filed = new Set([`${DAY}:12`]);
    expect(mergeOpportunities(store, run({ doNotKnock: (b: number) => b === 0 || b === 12, openJobs: (b: number) => (b === 4 ? ["P-9001"] : null) }), { keep: (k) => filed.has(k) })).toEqual({ added: 0, removed: 0 });
    expect(store.has(`${DAY}:12`)).toBe(true);
    expect(mergeOpportunities(store, job)).toEqual({ added: 0, removed: 0 });
  });
});

describe("the words", () => {
  it("say how near a building is to where a report was placed, never that a roof was hit", () => {
    // Code review 5: "within" is rounded up, so it is true (449 m is within 0.5 km, not 0.4 km).
    expect(reasonWords({ kind: "hail", reportId: "h", inches: 1.75, distanceM: 420 })).toBe("a hail report of 1.75 in placed within 0.5 km");
    expect(reasonWords({ kind: "hail", reportId: "h", inches: 1, distanceM: 449 })).toBe("a hail report of 1.00 in placed within 0.5 km");
    expect(reasonWords({ kind: "hail", reportId: "h", inches: 1, distanceM: 400 })).toBe("a hail report of 1.00 in placed within 0.4 km");
    // UX review 18: one phrase under 0.1 km.
    expect(reasonWords({ kind: "hail", reportId: "h", inches: 1, distanceM: 12 })).toBe("a hail report of 1.00 in placed less than 0.1 km away");
    expect(reasonWords({ kind: "hail", reportId: "h", inches: 1, distanceM: 60 })).toBe("a hail report of 1.00 in placed less than 0.1 km away");
    expect(reasonWords({ kind: "wind", reportId: "w", mph: 61.4, distanceM: 999 })).toBe("a wind report of 61 mph placed within 1.0 km");
    expect(reasonWords({ kind: "radar", mm: 30, band: 1 })).toBe("radar-estimated hail likely near here on this date (1 in to under 2 in)");
    expect(kmWords(60)).toBe("less than 0.1 km");
    expect(kmWords(101)).toBe("0.2 km");
    for (let m = 100; m <= 1000; m += 7) expect(Number(kmWords(m).split(" ")[0]) * 1000).toBeGreaterThanOrEqual(m);
    // A row names its reason once (UX review 18: no "hail report … hail report").
    expect(opportunityLine({ reasons: [{ kind: "hail", reportId: "h", inches: 1.75, distanceM: 420 }, { kind: "radar", mm: 30, band: 1 }] })).toBe(
      "Near a hail report of 1.75 in: placed within 0.5 km; Radar hail band: radar-estimated hail likely near here on this date (1 in to under 2 in)",
    );
    const all = run().rows.map(opportunityLine).join(" ");
    expect(all).not.toMatch(/damage|hit|roof was/i);
    expect(OPPORTUNITY_CAUTION).toBe("A reason to look, not proof that any roof was damaged.");
  });

  it("count the day's rows by reason, with or without the day", () => {
    const d = run();
    expect(dayCountLine(d)).toBe(
      "Wed Jul 9, 2025: 4 opportunity leads among the residential buildings of the public index (2 within 1 km of a hail report of 1 in or more; 1 within 1 km of a wind report of 58 mph or more; 1 under radar hail of 1 in or more).",
    );
    expect(dayCountLine(d, { day: false })).toMatch(/^4 opportunity leads among/);
  });

  // UX review 14: a building that meets two rules counts under each, so the parts add up to more than the total.
  it("say when the parts add up to more than the total, because a building can meet more than one rule", () => {
    const both = stormOpportunities({ day: DAY, index: decodeBuildings(encodeBuildings([[-96.9, 43.7], north(500)])), reports: REPORTS, radar: { ...RADAR, west: -96.735, north: 43.56, nx: 1, ny: 2, dlat: 0.01, values: [30, 30] } });
    expect(both.counts.hail + both.counts.wind + both.counts.radar).toBeGreaterThan(both.counts.total);
    expect(dayCountLine(both, { day: false })).toMatch(/; a building can meet more than one\)\.$/);
    expect(dayCountLine(run(), { day: false })).not.toContain("more than one");
  });
});

// UX review 5 (2026-11-29): 8,816 rows of coordinates could not be worked; the list groups them by the report or radar
// band that made them, each group with its buildings nearest first and its bounds for "Show on the map".
describe("the groups of a day's list", () => {
  it("makes one group per qualifying report with buildings within 1 km, then the radar bands, highest first", () => {
    const d = run();
    const g = groupOpportunities(d);
    expect(g.map((x) => x.id)).toEqual(["hail:h-big", "wind:w-60", "radar:1"]);
    expect(g[0]!.items.map((x) => x.o.building)).toEqual([0, 12]);
    expect(g[0]!.items[0]!.m).toBeCloseTo(500, 0);
    expect(g[2]!.items.map((x) => x.o.building)).toEqual([8]);
    for (const x of g) for (const { o } of x.items) expect(inBounds(o.at, x.box)).toBe(true);
    // No group for an unknown size or a report under the rule's size.
    expect(g.some((x) => x.report && ["h-unk", "h-small", "w-50", "w-unk"].includes(x.report.id))).toBe(false);
    expect(groupTitle(g[0]!, (r) => r.place ?? "")).toBe("Hail report of 1.75 in, Synthetic A: 2 buildings within 1 km");
    expect(groupTitle(g[1]!, (r) => r.place ?? "")).toBe("Wind report of 60 mph, Synthetic D: 1 building within 1 km");
    expect(groupTitle(g[2]!, () => "")).toBe("Radar hail band, 1 in to under 2 in: 1 building");
    expect(groupOpportunities(run({ radar: null })).map((x) => x.id)).toEqual(["hail:h-big", "wind:w-60"]);
  });

  it("name each report of unknown size or speed, and say it is not used", () => {
    const lines = unknownLines(run(), (r) => r.place ?? "");
    expect(lines).toEqual([
      "1 hail report of unknown size (Synthetic C) is not used: an unknown size is never counted as 1 in or more, and never read as small.",
      "1 wind report of unknown speed (Synthetic F) is not used: an unknown speed is never counted as 58 mph or more, and never read as low.",
    ]);
  });
});
