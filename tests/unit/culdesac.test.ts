// The synthetic Missoula cul-de-sac (fixtures/sample-missoula/culdesac/, built by scripts/sample-house/culdesac.py in Blender):
// twelve generated homes, each with a Roof Layer Studio file measured from its own model. Every file imports through the app's
// real importer, and its totals match the roof recomputed from the plane outlines and the roof mesh in its .glb.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isConfirmable, parseStudioExport, type ParsedStudioExport } from "../../packages/domain/src/studio-intake";
import { areaVector, FT, glbMeshArea, len, linesFromPlanes, type Plane } from "./roof-geometry";

const DIR = "fixtures/sample-missoula/culdesac";
type Lot = {
  lot: number; style: string; stories: number; roofShape: string; mainPitchIn12: number; roofColour: string; roofCondition: string;
  garage: string; sampleHouse: boolean; sceneMetres: { x: number; y: number }; facingDegrees: number;
  measured: Record<string, number>; file: string; planes: string; model: string; photos: { front: string };
};
const manifest = JSON.parse(readFileSync(`${DIR}/manifest.json`, "utf8")) as { synthetic: boolean; renders: Record<string, string>; lots: Lot[] };
const ok = (raw: string): ParsedStudioExport => {
  const r = parseStudioExport(raw);
  if (!r.ok) throw new Error(r.errors.join("; "));
  return r.export;
};
const line = (e: ParsedStudioExport, k: string) => e.lines.find((l) => l.kind === k)!;

describe("synthetic Missoula cul-de-sac", () => {
  it("has twelve distinct generated homes, one of them the sample house", () => {
    expect(manifest.synthetic).toBe(true);
    expect(manifest.lots.map((l) => l.lot)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(manifest.lots.filter((l) => l.sampleHouse).map((l) => l.lot)).toEqual([7]);
    expect(new Set(manifest.lots.map((l) => l.style)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(manifest.lots.map((l) => l.roofShape)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(manifest.lots.map((l) => l.roofCondition))).toEqual(new Set(["new", "good", "aged", "worn"]));
    expect(manifest.lots.some((l) => l.roofColour === "terracotta")).toBe(true);
    expect(new Set(manifest.lots.map((l) => JSON.stringify(l.measured))).size).toBe(12);
  });

  it("imports every home's roof through the studio importer, matching its planes and its .glb", () => {
    for (const lot of manifest.lots) {
      const raw = readFileSync(`${DIR}/${lot.file}`, "utf8");
      const e = ok(raw);
      expect(e.name, lot.file).toMatch(/^Synthetic .*not a real property$/);
      expect(e.houseSource).toBe("glb");
      expect(JSON.parse(raw).job).toEqual({ location: null, lat: null, lon: null, tz: "America/Denver" });
      const planes = (JSON.parse(readFileSync(`${DIR}/${lot.planes}`, "utf8")) as { planes: Plane[] }).planes;
      const area = planes.reduce((s, p) => s + len(areaVector(p.vertices)), 0) / FT ** 2;
      expect(Math.abs(line(e, "roof_area").value! - area), lot.file).toBeLessThanOrEqual(1);
      const t = linesFromPlanes(planes);
      expect(t.nonManifold + t.headwall, lot.file).toBe(0);
      for (const k of ["eave", "rake", "ridge", "hip", "valley"] as const) {
        const v = line(e, k);
        if (t[k] === 0) expect(v.value, `${lot.file} ${k}`).toBeNull(); // the studio's 0: unknown, never a known 0
        else expect(Math.abs(v.value! - t[k] * 12), `${lot.file} ${k}`).toBeLessThanOrEqual(1);
      }
      expect(line(e, "eave").value).toBeGreaterThan(0);
      expect(line(e, "ridge").value).toBeGreaterThan(0);
      expect(line(e, "pitch").value, lot.file).toBe(lot.mainPitchIn12);
      expect(isConfirmable(line(e, "roof_area"))).toBe(true);
      expect(glbMeshArea(`${DIR}/${lot.model}`, "Roof") / FT ** 2, lot.model).toBeCloseTo(lot.measured.areaSqft!, 0);
      expect(lot.measured).toEqual(JSON.parse(raw).measured);
    }
  });

  it("puts the sample house on lot 7 with the same measurements", () => {
    const sample = JSON.parse(readFileSync("fixtures/sample-missoula/house/sample-house.rooftec.json", "utf8"));
    const lot7 = JSON.parse(readFileSync(`${DIR}/lot-07/house.rooftec.json`, "utf8"));
    expect(lot7.measured).toEqual(sample.measured);
    expect(lot7.measure.gauges).toEqual(sample.measure.gauges);
  });

  it("has every listed photo, no address, and stays inside its size budget", () => {
    const listed = [...Object.values(manifest.renders), ...manifest.lots.map((l) => l.photos.front)];
    for (const f of listed) expect(existsSync(`${DIR}/${f}`), f).toBe(true);
    let total = 0;
    const walk = (d: string): void => {
      for (const f of readdirSync(d)) {
        const p = `${d}/${f}`;
        if (statSync(p).isDirectory()) walk(p);
        else {
          total += statSync(p).size;
          if (f.endsWith(".jpg")) expect(statSync(p).size, p).toBeLessThan(1_500_000);
          if (/\.(json|md)$/.test(f)) expect(readFileSync(p, "utf8"), p).not.toMatch(/\b\d{2,5}\s+\w+\s+(Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Court|Ct|Way|Place|Pl)\b/i);
        }
      }
    };
    walk(DIR);
    expect(total).toBeLessThan(15_000_000);
  });
});
