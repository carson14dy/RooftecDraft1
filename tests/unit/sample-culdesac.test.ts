import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { culdesacFront, culdesacLots, culdesacStudio } from "../../server/sample-culdesac-files";
import { ANCHOR, footprintOf, LOT_STAGES, lotAddress, lotAddressLine, lotPerson, lotSourceId, scenePoint, uuidFor } from "../../server/sample-culdesac-layout";

// Sample Court (docs/briefs/sample2-culdesac.md): the layout math and the bundled files. Pure; every value is synthetic.
const DIR = join(__dirname, "../../fixtures/sample-missoula/culdesac");
const metres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const dy = (b.lat - a.lat) * 111_320;
  const dx = (b.lng - a.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180);
  return { dx, dy, d: Math.hypot(dx, dy) };
};

describe("scene to map", () => {
  it("puts the origin on the anchor and measures metres east and north, scaling longitude by cos(latitude)", () => {
    expect(scenePoint(0, 0)).toEqual({ lat: ANCHOR.lat, lng: ANCHOR.lng });
    const p = scenePoint(100, 200);
    const m = metres(ANCHOR, p);
    expect(m.dx).toBeCloseTo(100, 1);
    expect(m.dy).toBeCloseTo(200, 1);
    expect(p.lat).toBeGreaterThan(ANCHOR.lat);
    expect(p.lng).toBeGreaterThan(ANCHOR.lng);
  });

  it("keeps all twelve lots inside the block the brief checked", () => {
    for (const l of culdesacLots()) {
      const p = scenePoint(l.sceneMetres.x, l.sceneMetres.y);
      expect(p.lng, `lot ${l.lot}`).toBeGreaterThan(-114.0817);
      expect(p.lng).toBeLessThan(-114.0803);
      expect(p.lat).toBeGreaterThan(46.8981);
      expect(p.lat).toBeLessThan(46.9001);
    }
  });
});

describe("addresses, stages and people", () => {
  it("numbers lot n as 1nn Sample Ct, Missoula, MT 59808", () => {
    expect(lotAddressLine(1)).toBe("101 Sample Ct");
    expect(lotAddressLine(7)).toBe("107 Sample Ct");
    expect(lotAddress(12)).toBe("112 Sample Ct, Missoula, MT 59808");
  });
  it("gives every lot a stage, lot 7 the main job", () => {
    expect(Object.keys(LOT_STAGES)).toHaveLength(12);
    expect(LOT_STAGES[7]).toBe("main_job");
    expect(LOT_STAGES[6]).toBe("inspected");
  });
  it("keeps every person fictional: 406-555-01xx, @example.com, unique per lot, none at the main job's 0142 and 0143", () => {
    const seen = new Set<string>();
    for (let lot = 1; lot <= 12; lot++) {
      const p = lotPerson(lot);
      expect(p.phone).toMatch(/^406-555-01\d\d$/);
      expect(p.email).toMatch(/^[a-z]+\.sample@example\.com$/);
      expect(p.name).toMatch(/^[A-Z][a-z]+ Sample$/);
      expect(["406-555-0142", "406-555-0143"]).not.toContain(p.phone);
      seen.add(p.phone);
    }
    expect(seen.size).toBe(12);
  });
  it("makes a fixed, valid UUID per lot", () => {
    const ids = Array.from({ length: 12 }, (_, i) => lotSourceId(i + 1));
    expect(new Set(ids).size).toBe(12);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(lotSourceId(3)).toBe(lotSourceId(3));
    expect(uuidFor("a")).not.toBe(uuidFor("b"));
  });
});

describe("the footprint", () => {
  const corners = (style: string, x: number, y: number, facing: number) => footprintOf(style, x, y, facing).polygon.coordinates[0]!;
  const sideLengths = (ring: number[][]) => ring.slice(0, 4).map((c, i) => metres({ lat: c[1]!, lng: c[0]! }, { lat: ring[i + 1]![1]!, lng: ring[i + 1]![0]! }).d);

  it("is a closed rectangle of the style's size around the lot point", () => {
    for (const [style, w, d] of [["ranch", 18, 11], ["two-story", 12, 10], ["split-level", 15, 10], ["raised ranch", 14, 9]] as const) {
      const ring = corners(style, 13, 98, 270);
      expect(ring).toHaveLength(5);
      expect(ring[0]).toEqual(ring[4]);
      const [a, b, c, e] = sideLengths(ring);
      expect([a!, b!].sort((p, q) => p - q).map((v) => Math.round(v))).toEqual([d, w].sort((p, q) => p - q));
      expect(Math.round(c!)).toBe(Math.round(a!));
      expect(Math.round(e!)).toBe(Math.round(b!));
      const centre = { lat: ring.slice(0, 4).reduce((t, r) => t + r[1]!, 0) / 4, lng: ring.slice(0, 4).reduce((t, r) => t + r[0]!, 0) / 4 };
      expect(metres(scenePoint(13, 98), centre).d).toBeLessThan(0.2);
    }
  });

  it("turns with the facing: the long side runs along the street", () => {
    // facing east (90): the front is toward +x, so the frontage (18 m for a ranch) runs north-south
    const east = corners("ranch", 0, 0, 90);
    const ys = east.map((c) => c[1]!);
    const xs = east.map((c) => c[0]!);
    const northSouth = metres({ lat: Math.min(...ys), lng: xs[0]! }, { lat: Math.max(...ys), lng: xs[0]! }).d;
    const eastWest = metres({ lat: ys[0]!, lng: Math.min(...xs) }, { lat: ys[0]!, lng: Math.max(...xs) }).d;
    expect(northSouth).toBeCloseTo(18, 0);
    expect(eastWest).toBeCloseTo(11, 0);
    // facing north (0): the other way round
    const north = corners("ranch", 0, 0, 0);
    const nx = north.map((c) => c[0]!);
    const ny = north.map((c) => c[1]!);
    expect(metres({ lat: ny[0]!, lng: Math.min(...nx) }, { lat: ny[0]!, lng: Math.max(...nx) }).d).toBeCloseTo(18, 0);
    expect(metres({ lat: Math.min(...ny), lng: nx[0]! }, { lat: Math.max(...ny), lng: nx[0]! }).d).toBeCloseTo(11, 0);
  });

  it("reports the area in square feet, and a tilted house keeps it", () => {
    expect(footprintOf("ranch", 0, 0, 0).areaSqft).toBe(Math.round(18 * 11 * 10.7639104));
    expect(footprintOf("ranch", 0, 0, 146).areaSqft).toBe(footprintOf("ranch", 0, 0, 0).areaSqft);
  });
});

describe("the bundled cul-de-sac", () => {
  const onDisk = JSON.parse(readFileSync(join(DIR, "manifest.json"), "utf8")) as { lots: Array<{ lot: number; style: string; sampleHouse: boolean }> };
  it("holds the twelve lots of the manifest, lot 7 the sample house", () => {
    const lots = culdesacLots();
    expect(lots.map((l) => l.lot)).toEqual(onDisk.lots.map((l) => l.lot));
    expect(lots).toHaveLength(12);
    expect(lots.find((l) => l.sampleHouse)?.lot).toBe(7);
  });
  it("holds each lot's studio file as it is on disk, and each front photo byte for byte (loaded on request)", async () => {
    for (let lot = 1; lot <= 12; lot++) {
      const dir = join(DIR, `lot-${String(lot).padStart(2, "0")}`);
      expect(culdesacStudio(lot)?.equals(readFileSync(join(dir, "house.rooftec.json"))), `studio ${lot}`).toBe(true);
      expect((await culdesacFront(lot))?.equals(readFileSync(join(dir, "front.jpg"))), `front ${lot}`).toBe(true);
    }
    expect(await culdesacFront(99)).toBeNull();
  });
});

describe("rig photos", () => {
  it("lists eight rig photos per lot, each in an upload stage the app has, and loads their bytes on request", async () => {
    const { UPLOAD_STAGES } = await import("@rooftec/domain");
    const { culdesacRigList, culdesacRigPhoto } = await import("../../server/sample-culdesac-files");
    for (const l of culdesacLots()) {
      const rig = culdesacRigList(l);
      expect(rig, `lot ${l.lot}`).toHaveLength(8);
      for (const r of rig) expect(Object.hasOwn(UPLOAD_STAGES, r.stage), `${r.file} ${r.stage}`).toBe(true);
    }
    const first = culdesacRigList(culdesacLots()[3]!)[0]!;
    expect((await culdesacRigPhoto(first.file))!.length).toBeGreaterThan(1000);
    expect(await culdesacRigPhoto("lot-99/photos/none.jpg")).toBeNull();
  });
});
