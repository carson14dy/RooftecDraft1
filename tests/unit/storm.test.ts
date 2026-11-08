import { describe, expect, it } from "vitest";

import {
  distanceMetres,
  meshBin,
  meshCell,
  meshWindow,
  NEVER_SAY,
  outageFor,
  parseSpcDaily,
  parseSpcDatabase,
  RADAR_HAIL_WORDS,
  RADAR_UNBINNED_NOTE,
  RADAR_UNBINNED_WORDS,
  radarWords,
  reportWords,
  StormParseError,
} from "../../packages/domain/src/storm";

// MX3 storm parsing (2026-11-08). The rows are synthetic, written in SPC's published formats; no NOAA file is
// committed (CLAUDE.md: git holds synthetic fixtures only).

describe("SPC daily report files", () => {
  const hail = [
    "Time,Size,Location,County,State,Lat,Lon,Comments",
    "2318,150,4 WSW Sample Town,Minnehaha,SD,43.52,-96.8,QUARTER TO PING PONG BALL, MEASURED (FSD)",
    "0405,UNK,2 N Sample Town,Lincoln,SD,43.5,-96.7,(FSD)",
    "2318,150,4 WSW Sample Town,Minnehaha,SD,43.52,-96.8,(FSD)",
  ].join("\n");

  it("reads hail in 1/100 inch, keeps UNK unknown, and keeps only the office code from the comment", () => {
    const rows = parseSpcDaily("hail", "2026-04-13", hail);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ kind: "hail", evidence: "reported", magnitude: 1.5, unit: "in", office: "FSD", county: "Minnehaha", state: "SD", preliminary: true });
    expect(JSON.stringify(rows)).not.toContain("PING PONG");
    expect(rows[1]!.magnitude).toBeNull();
    expect(reportWords(rows[1]!)).toBe("Hail, size not reported");
  });

  it("puts a time before 1200 UTC on the next UTC day: one file runs 1200 to 1159 UTC", () => {
    const rows = parseSpcDaily("hail", "2026-04-13", hail);
    expect(rows[0]!.occurredAt).toBe("2026-04-13T23:18:00.000Z");
    expect(rows[1]!.occurredAt).toBe("2026-04-14T04:05:00.000Z");
  });

  it("gives every row a stable key, and two identical rows two keys", () => {
    const a = parseSpcDaily("hail", "2026-04-13", hail);
    const b = parseSpcDaily("hail", "2026-04-13", hail);
    expect(a.map((r) => r.sourceKey)).toEqual(b.map((r) => r.sourceKey));
    expect(new Set(a.map((r) => r.sourceKey)).size).toBe(3);
  });

  it("reads wind in mph and tornado ratings, with UNK unknown", () => {
    const wind = parseSpcDaily("wind", "2025-07-09", "Time,Speed,Location,County,State,Lat,Lon,Comments\n2342,65,Sample,Minnehaha,SD,43.53,-96.84,(FSD)\n2350,UNK,Sample,Minnehaha,SD,43.53,-96.84,TREES DOWN, (FSD)");
    expect(wind.map((r) => [r.magnitude, r.unit])).toEqual([[65, "mph"], [null, "mph"]]);
    const torn = parseSpcDaily("tornado", "2025-07-09", "Time,F_Scale,Location,County,State,Lat,Lon,Comments\n2300,EF1,Sample,Minnehaha,SD,43.6,-96.7,(FSD)\n2301,UNK,Sample,Minnehaha,SD,43.6,-96.7,(FSD)");
    expect(torn.map((r) => r.fScale)).toEqual(["EF1", null]);
    expect(reportWords(torn[1]!)).toBe("Tornado reported, strength not rated");
  });

  it("refuses a row it cannot read, rather than storing a guess", () => {
    expect(() => parseSpcDaily("hail", "2026-04-13", "2518,100,X,Y,SD,43.5,-96.7,")).toThrow(StormParseError);
    expect(() => parseSpcDaily("hail", "2026-04-13", "1200,100,X,Y,SD,,-96.7,")).toThrow(StormParseError);
    expect(() => parseSpcDaily("hail", "13-04-2026", "")).toThrow(StormParseError);
  });
});

describe("SPC severe weather database", () => {
  const header = "om,yr,mo,dy,date,time,tz,st,stf,stn,mag,inj,fat,loss,closs,slat,slon,elat,elon,len,wid";
  it("reads CST (UTC−6) times, hail inches, wind knots as mph, and tornado paths", () => {
    const hail = parseSpcDatabase("hail", `${header}\n101,2025,7,9,2025-07-09,23:42:00,3,SD,46,0,1.00,0,0,0,0,43.53,-96.84,0,0,0,0`);
    expect(hail[0]).toMatchObject({ occurredAt: "2025-07-10T05:42:00.000Z", magnitude: 1, unit: "in", preliminary: false, sourceKey: "spc_database:hail:2025:101" });
    const wind = parseSpcDatabase("wind", `${header}\n7,2025,6,1,2025-06-01,18:00:00,3,SD,46,0,52,0,0,0,0,43.5,-96.7,0,0,0,0`);
    expect(wind[0]).toMatchObject({ magnitude: 60, unit: "mph" });
    const torn = parseSpcDatabase("tornado", `${header}\n9,2026,5,10,2026-05-10,17:00:00,3,SD,46,0,1,0,0,0,0,43.6,-96.75,43.62,-96.7,3.1,100\n10,2026,5,10,2026-05-10,17:30:00,3,SD,46,0,-9,0,0,0,0,43.6,-96.75,0,0,0,0`);
    expect(torn[0]).toMatchObject({ fScale: "F1", endLat: 43.62, endLon: -96.7 });
    expect(torn[1]).toMatchObject({ fScale: null, endLat: null, endLon: null });
  });

  it("skips a row whose position is the database's 0 (unknown), and refuses a non-CST row", () => {
    expect(parseSpcDatabase("hail", `${header}\n1,2025,7,9,x,23:42:00,3,SD,46,0,1.00,0,0,0,0,0,0,0,0,0,0`)).toEqual([]);
    expect(() => parseSpcDatabase("hail", `${header}\n1,2025,7,9,x,23:42:00,9,SD,46,0,1.00,0,0,0,0,43.5,-96.7,0,0,0,0`)).toThrow(StormParseError);
  });
});

describe("radar-estimated hail (MRMS MESH)", () => {
  it("keeps −1 (no MESH) and −3 (no coverage) apart from a real zero, and never as no hail", () => {
    expect(meshCell(-3)).toEqual({ status: "no_coverage" });
    expect(meshCell(-1)).toEqual({ status: "no_mesh" });
    expect(meshCell(0)).toEqual({ status: "estimate", mm: 0, inches: 0 });
    expect(meshCell(34.4)).toEqual({ status: "estimate", mm: 34.4, inches: 1.35 });
    expect(meshBin(meshCell(-3), [1, 2])).toEqual({ known: false, reason: "no radar coverage here (MRMS −3)" });
  });

  it("bins only coarsely, and draws no bin while the edges are unset (W11)", () => {
    expect(meshBin(meshCell(20), [1, 2])).toEqual({ known: true, value: "under 1 in" });
    expect(meshBin(meshCell(34.4), [1, 2])).toEqual({ known: true, value: "1 to 2 in" });
    expect(meshBin(meshCell(60), [1, 2])).toEqual({ known: true, value: "2 in or more" });
    expect(meshBin(meshCell(34.4), null)).toEqual({ known: false, reason: "hail-size bins are not set (WX-1)" });
  });

  it("reads a daily file's valid time as the end of a 24-hour window, not the hail time", () => {
    expect(meshWindow("2025-07-10T12:00:00Z")).toEqual({ from: "2025-07-09T12:00:00.000Z", to: "2025-07-10T12:00:00.000Z" });
  });

  it("flags the KFSD outage days and uses the plan's words, never a damage claim", () => {
    expect(outageFor("2026-06-27")).toContain("KFSD");
    expect(outageFor("2026-07-01")).toBeNull();
    expect(RADAR_HAIL_WORDS).toBe("radar-estimated hail likely near here on this date");
    for (const words of NEVER_SAY) expect(RADAR_HAIL_WORDS.toLowerCase()).not.toContain(words);
  });

  it("says only \"above zero\" while the hail bins are unset, and W11's words once they are set (MX2)", () => {
    expect(radarWords(null)).toEqual({ words: "radar estimate above zero: any size, even a trace", binned: false, note: RADAR_UNBINNED_NOTE });
    expect(radarWords([])).toMatchObject({ binned: false });
    expect(radarWords([1, 2])).toEqual({ words: RADAR_HAIL_WORDS, binned: true, note: null });
    expect(RADAR_UNBINNED_WORDS).not.toMatch(/likely|hail damage|roof/i);
    for (const words of NEVER_SAY) expect(RADAR_UNBINNED_NOTE.toLowerCase()).not.toContain(words);
  });

  it("measures distance on the sphere: 0.01° of latitude is about 1.11 km", () => {
    expect(distanceMetres({ lat: 43.5, lon: -96.7 }, { lat: 43.51, lon: -96.7 })).toBeCloseTo(1112, -1);
  });
});
