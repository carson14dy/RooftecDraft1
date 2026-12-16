// The synthetic Missoula cul-de-sac (fixtures/sample-missoula/culdesac/, built by scripts/sample-house/culdesac.py in Blender):
// twelve generated homes, each with a Roof Layer Studio file measured from its own model. Every file imports through the app's
// real importer, and its totals match the roof recomputed from the plane outlines and the roof mesh in its .glb.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { UPLOAD_STAGES } from "../../packages/domain/src/photos";
import { isConfirmable, parseStudioExport, type ParsedStudioExport } from "../../packages/domain/src/studio-intake";
import { areaVector, FT, glbMeshArea, len, linesFromPlanes, type Plane } from "./roof-geometry";

const DIR = "fixtures/sample-missoula/culdesac";
type Lot = {
  lot: number; style: string; stories: number; roofShape: string; mainPitchIn12: number; roofColour: string; roofCondition: string;
  garage: string; sampleHouse: boolean; sceneMetres: { x: number; y: number }; facingDegrees: number;
  measured: Record<string, number>; file: string; planes: string; model: string;
  photos: { front: string; rig?: RigPhoto[] };
};
type RigPhoto = {
  lot: number; shot: string; stage: string; group: string; file: string; rig: string;
  intrinsics: { width: number; height: number; fx: number; fy: number; cx: number; cy: number };
  pose: { center: number[]; R: number[][]; t: number[] };
  renderedOn: string;
};

/** Width and height from a baseline or progressive JPEG's frame header. */
function jpegSize(path: string): [number, number] {
  const b = readFileSync(path);
  let i = 2;
  while (i < b.length) {
    const marker = b[i + 1]!;
    const len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + len;
  }
  throw new Error(`${path}: no JPEG frame header`);
}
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

  it("has each home's eight rig photos under the app's own stage, with the true pose of the rendered image", () => {
    const shots = ["front", "back", "left", "right", "roof-1", "roof-2", "drone-oblique", "drone-nadir"];
    for (const lot of manifest.lots) {
      const rig = lot.photos.rig ?? [];
      expect(rig.map((p) => p.shot), `lot ${lot.lot}`).toEqual(shots);
      for (const p of rig) {
        expect(Object.keys(UPLOAD_STAGES)).toContain(p.stage);
        expect(p.group, p.file).toMatch(/^(side:(front|back|left|right)|roof-section:[a-z-]+|drone:(angle|straight-down))$/);
        expect(p.file).toBe(`lot-${String(lot.lot).padStart(2, "0")}/photos/${p.shot}.jpg`);
        expect(jpegSize(`${DIR}/${p.file}`), p.file).toEqual([p.intrinsics.width, p.intrinsics.height]);
        expect(p.renderedOn, p.file).toMatch(/^(GPU|CPU) /);
        // R is a rotation (world -> camera, OpenCV axes) and t = -R c.
        const R = p.pose.R;
        for (let i = 0; i < 3; i++) {
          for (let j = 0; j < 3; j++) {
            const d = R[i]![0]! * R[j]![0]! + R[i]![1]! * R[j]![1]! + R[i]![2]! * R[j]![2]!;
            expect(d).toBeCloseTo(i === j ? 1 : 0, 6);
          }
          const t = -(R[i]![0]! * p.pose.center[0]! + R[i]![1]! * p.pose.center[1]! + R[i]![2]! * p.pose.center[2]!);
          expect(p.pose.t[i]).toBeCloseTo(t, 6);
        }
      }
    }
  });

  it("has every listed photo, no address, and stays inside its size budget", () => {
    const listed = [...Object.values(manifest.renders), ...manifest.lots.flatMap((l) => [l.photos.front, ...(l.photos.rig ?? []).map((p) => p.file)])];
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
