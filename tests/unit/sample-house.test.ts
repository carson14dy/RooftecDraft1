// The synthetic Missoula sample house (fixtures/sample-missoula/house/, built by scripts/sample-house/build_house.py in Blender).
// Imports its Roof Layer Studio file through the app's real importer, then checks the imported totals against the model three ways:
// recomputed from the roof planes' own vertices (roof-planes.json), from the roof mesh inside the committed .glb, and in closed form
// from the dimensions the script states. Blender is not needed here.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FINDING_KINDS, INSPECTION_LINES } from "../../packages/domain/src/inspection";
import { PHOTO_STAGES, UPLOAD_STAGES } from "../../packages/domain/src/photos";
import { isConfirmable, parseStudioExport, type ParsedStudioExport } from "../../packages/domain/src/studio-intake";

const DIR = "fixtures/sample-missoula/house";
const FT = 0.3048;
type V3 = [number, number, number];
type Plane = { id: string; pitchIn12: number; areaSqft: number; vertices: V3[] };
type Edge = { kind: string; from: V3; to: V3; lengthFt: number };

const raw = readFileSync(`${DIR}/sample-house.rooftec.json`, "utf8");
const file = JSON.parse(raw) as { measured: Record<string, number>; job: Record<string, unknown>; house: { fileName: string } };
const model = JSON.parse(readFileSync(`${DIR}/roof-planes.json`, "utf8")) as { planes: Plane[]; edges: Edge[] };

const imported = (): ParsedStudioExport => {
  const r = parseStudioExport(raw);
  if (!r.ok) throw new Error(r.errors.join("; "));
  return r.export;
};
const line = (e: ParsedStudioExport, k: string) => e.lines.find((l) => l.kind === k)!;

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);

/** Newell's method: twice the area vector of a planar polygon. */
function areaVector(vs: V3[]): V3 {
  let n: V3 = [0, 0, 0];
  vs.forEach((v, i) => (n = add(n, cross(v, vs[(i + 1) % vs.length]!))));
  return scale(n, 0.5);
}

/** Classify every roof line from the plane outlines alone: shared by two planes (ridge, hip, valley) or on one (eave, rake). */
function linesFromPlanes(planes: Plane[]) {
  const key = (a: V3, b: V3) => [a, b].map((p) => p.map((c) => c.toFixed(3)).join(",")).sort().join("|");
  const seen = new Map<string, { a: V3; b: V3; normal: V3; inward: V3 }[]>();
  for (const p of planes) {
    const av = areaVector(p.vertices);
    const normal = scale(av, 1 / len(av));
    p.vertices.forEach((a, i) => {
      const b = p.vertices[(i + 1) % p.vertices.length]!;
      const inward = cross(normal, sub(b, a));
      const k = key(a, b);
      seen.set(k, [...(seen.get(k) ?? []), { a, b, normal, inward: scale(inward, 1 / len(inward)) }]);
    });
  }
  const totals: Record<string, number> = { eave: 0, rake: 0, ridge: 0, hip: 0, valley: 0, headwall: 0 };
  for (const sides of seen.values()) {
    const { a, b } = sides[0]!;
    const level = Math.abs(a[2] - b[2]) < 1e-4;
    const lengthFt = len(sub(b, a)) / FT;
    let kind: string;
    if (sides.length === 2) {
      const mid = scale(add(a, b), 0.5);
      const convex = dot(sub(add(mid, scale(sides[1]!.inward, 0.05)), a), sides[0]!.normal) < 0;
      kind = level ? (convex ? "ridge" : "valley") : convex ? "hip" : "valley";
    } else {
      expect(sides).toHaveLength(1);
      kind = level ? (sides[0]!.inward[2] > 0 ? "eave" : "headwall") : "rake";
    }
    totals[kind]! += lengthFt;
  }
  return totals;
}

/** Sum of the triangle areas of the mesh named "Roof" in a binary glTF, in square metres. */
function glbRoofArea(path: string): number {
  const buf = readFileSync(path);
  expect(buf.readUInt32LE(0)).toBe(0x46546c67); // "glTF"
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8"));
  const bin = buf.subarray(28 + jsonLen);
  const roof = gltf.meshes.find((m: { name: string }) => m.name === "Roof");
  expect(roof).toBeDefined();
  const view = (accessorIndex: number) => {
    const acc = gltf.accessors[accessorIndex];
    const bv = gltf.bufferViews[acc.bufferView];
    return { acc, bv, offset: (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0) };
  };
  let area = 0;
  for (const prim of roof.primitives) {
    const pos = view(prim.attributes.POSITION);
    const stride = pos.bv.byteStride ?? 12;
    const p = (i: number): V3 => [0, 1, 2].map((c) => bin.readFloatLE(pos.offset + i * stride + c * 4)) as V3;
    const idx = view(prim.indices);
    const size = { 5121: 1, 5123: 2, 5125: 4 }[idx.acc.componentType as 5121 | 5123 | 5125];
    const at = (i: number) => (size === 1 ? bin.readUInt8(idx.offset + i) : size === 2 ? bin.readUInt16LE(idx.offset + i * 2) : bin.readUInt32LE(idx.offset + i * 4));
    for (let t = 0; t < idx.acc.count; t += 3) {
      const [a, b, c] = [p(at(t)), p(at(t + 1)), p(at(t + 2))];
      area += len(cross(sub(b, a), sub(c, a))) / 2;
    }
  }
  return area;
}

describe("synthetic Missoula sample house", () => {
  it("imports through the studio importer as draft, confirmable lines", () => {
    const e = imported();
    expect(e.name).toMatch(/^Synthetic sample house/);
    expect(e.houseSource).toBe("glb");
    expect(e.tier).toBe("synthetic model");
    expect(e.savedAt).toBe("2026-12-15T12:00:00.000Z");
    expect(e.lines.filter(isConfirmable).map((l) => l.kind)).toEqual(["roof_area", "eave", "rake", "ridge", "hip", "valley"]);
    expect(line(e, "roof_area").value).toBe(Math.round(file.measured.areaSqft!));
    for (const k of ["eave", "rake", "ridge", "hip", "valley"]) expect(line(e, k).value).toBe(Math.round(file.measured[`${k}Ft`]! * 12));
    expect(line(e, "pitch")).toMatchObject({ value: 7, unit: "in12", note: "Field gauge readings: 6 faces" });
    expect(line(e, "waste_pct").value).toBe(10); // the synthetic 10% fixtures use; QTY-3 is unset
    expect(e.estimate).toEqual({ savedOn: null, rows: [] });
  });

  it("carries no address or location", () => {
    expect(file.job).toEqual({ location: null, lat: null, lon: null, tz: "America/Denver" });
    for (const f of readdirSync(DIR).filter((n) => /\.(json|md)$/.test(n))) {
      expect(readFileSync(`${DIR}/${f}`, "utf8"), f).not.toMatch(/\b\d{2,5}\s+\w+\s+(Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Court|Ct|Way|Place|Pl)\b/i);
    }
  });

  it("matches the roof recomputed from the planes' vertices", () => {
    const e = imported();
    const area = model.planes.reduce((s, p) => s + len(areaVector(p.vertices)), 0) / FT ** 2;
    expect(Math.abs(line(e, "roof_area").value! - area)).toBeLessThanOrEqual(1);
    for (const p of model.planes) {
      const n = areaVector(p.vertices);
      expect(n[2]).toBeGreaterThan(0);
      expect(12 * Math.hypot(n[0], n[1]) / n[2]).toBeCloseTo(p.pitchIn12, 3);
      expect(len(n) / FT ** 2).toBeCloseTo(p.areaSqft, 1);
    }
    const totals = linesFromPlanes(model.planes);
    // Within an inch: the file's 2-decimal feet and the unrounded recomputation may round to neighbouring inches.
    for (const k of ["eave", "rake", "ridge", "hip", "valley"]) expect(Math.abs(line(e, k).value! - totals[k]! * 12)).toBeLessThanOrEqual(1);
    expect(totals.headwall).toBe(0);
    // The edge list the script wrote agrees with the recomputation.
    for (const k of ["eave", "rake", "ridge", "hip", "valley"]) {
      expect(model.edges.filter((x) => x.kind === k).reduce((s, x) => s + x.lengthFt, 0)).toBeCloseTo(totals[k]!, 1);
    }
  });

  it("matches the closed form of the stated dimensions", () => {
    // build_house.py: a 54 x 28 ft ranch under a 7/12 hip roof, a 24 ft wide garage projecting 22 ft under a 6/12 front gable, 1.5 ft overhangs.
    const half = (28 + 3) / 2; // main half span, ft
    const gHalf = (24 + 3) / 2; // garage half span, ft
    const gRise = gHalf * 0.5;
    const meet = gRise / (7 / 12); // the garage ridge runs this far up the main front plane
    const m = file.measured;
    expect(m.eaveFt).toBeCloseTo(57 * 2 + 31 * 2 - 27 + 22 * 2, 1);
    expect(m.rakeFt).toBeCloseTo(2 * Math.hypot(gHalf, gRise), 1);
    expect(m.ridgeFt).toBeCloseTo(57 - 2 * half + 22 + meet, 1);
    expect(m.hipFt).toBeCloseTo(4 * Math.hypot(half, half, half * (7 / 12)), 1);
    expect(m.valleyFt).toBeCloseTo(2 * Math.hypot(gHalf, meet, gRise), 1);
    // Plan area: the main eave rectangle plus the garage beyond it, each plane's slope area times cos(pitch).
    const plan = model.planes.reduce((s, p) => s + areaVector(p.vertices)[2], 0) / FT ** 2;
    expect(plan).toBeCloseTo(57 * 31 + 27 * 22, 1);
    expect(m.squares).toBeCloseTo(m.areaSqft! / 100, 2);
  });

  it("matches the roof mesh inside the .glb", () => {
    expect(file.house.fileName).toBe("sample-house.glb");
    expect(glbRoofArea(`${DIR}/sample-house.glb`) / FT ** 2).toBeCloseTo(file.measured.areaSqft!, 0);
  });

  it("keeps the renders and model small", () => {
    const files = [...readdirSync(`${DIR}/renders`), ...["before", "during", "after"].flatMap((p) => readdirSync(`${DIR}/renders/${p}`).map((f) => `${p}/${f}`))]
      .filter((f) => f.endsWith(".jpg"));
    expect(files.length).toBeGreaterThanOrEqual(50);
    let total = statSync(`${DIR}/sample-house.glb`).size;
    for (const f of files) {
      const size = statSync(`${DIR}/renders/${f}`).size;
      expect(size, f).toBeLessThan(400_000);
      total += size;
    }
    expect(total).toBeLessThan(5_000_000);
  });

  it("files every rendered photo under one of the app's own photo stages", () => {
    type Photo = { phase: string; shot: string; stage: string; group: string | null; inspectionLine: string | null; finding: string | null; file: string; width: number; height: number; captureDay: number };
    const manifest = JSON.parse(readFileSync(`${DIR}/renders/manifest.json`, "utf8")) as { synthetic: boolean; photos: Photo[] };
    expect(manifest.synthetic).toBe(true);
    const files = new Set<string>();
    for (const p of manifest.photos) {
      expect(Object.keys(UPLOAD_STAGES), p.file).toContain(p.stage);
      if (p.inspectionLine !== null) expect(Object.keys(INSPECTION_LINES), p.file).toContain(p.inspectionLine);
      if (p.finding !== null) expect(Object.keys(FINDING_KINDS), p.file).toContain(p.finding);
      if (p.group !== null) expect(p.group, p.file).toMatch(/^(side:(front|back|left|right)|roof-section:[a-z-]+|accessory:[a-z0-9-]+|drone:[a-z-]+)$/);
      expect(statSync(`${DIR}/${p.file}`).size, p.file).toBeGreaterThan(0);
      expect(files.has(p.file), p.file).toBe(false);
      files.add(p.file);
      expect(p.captureDay).toBe({ before: 0, during: 1, after: 2 }[p.phase]);
    }
    // Every required closeout stage has photos, and each roof section is photographed from above before and after.
    for (const stage of Object.keys(PHOTO_STAGES)) expect(manifest.photos.some((p) => p.stage === stage), stage).toBe(true);
    for (const plane of model.planes) {
      for (const phase of ["before", "after"]) expect(manifest.photos.some((p) => p.phase === phase && p.group === `roof-section:${plane.id}`), `${phase} ${plane.id}`).toBe(true);
    }
    for (const side of ["front", "back", "left", "right"]) expect(manifest.photos.filter((p) => p.group === `side:${side}`).length, side).toBeGreaterThanOrEqual(2);
    // Every image in renders/ is in the manifest.
    const onDisk = [...readdirSync(`${DIR}/renders`).filter((f) => f.endsWith(".jpg")), ...["before", "during", "after"].flatMap((ph) => readdirSync(`${DIR}/renders/${ph}`).map((f) => `${ph}/${f}`))];
    expect(onDisk.map((f) => `renders/${f}`).sort()).toEqual([...files].sort());
  });
});
