// Roof geometry helpers for the synthetic sample fixtures: recompute a roof's lines and areas from its plane outlines, and read
// the roof mesh area out of a binary glTF. Independent of the Blender scripts that wrote the fixtures.
import { readFileSync } from "node:fs";

export const FT = 0.3048;
export type V3 = [number, number, number];
export type Plane = { id: string; pitchIn12: number; areaSqft: number; vertices: V3[] };

export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);

/** Newell's method: the area vector of a planar polygon (its length is the area). */
export function areaVector(vs: V3[]): V3 {
  let n: V3 = [0, 0, 0];
  vs.forEach((v, i) => (n = add(n, cross(v, vs[(i + 1) % vs.length]!))));
  return scale(n, 0.5);
}

/** Every roof line from the plane outlines alone, in feet: shared by two planes (ridge, hip, valley) or on one (eave, rake). */
export function linesFromPlanes(planes: Plane[]): Record<"eave" | "rake" | "ridge" | "hip" | "valley" | "headwall" | "nonManifold", number> {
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
  const totals = { eave: 0, rake: 0, ridge: 0, hip: 0, valley: 0, headwall: 0, nonManifold: 0 };
  for (const sides of seen.values()) {
    const { a, b } = sides[0]!;
    const level = Math.abs(a[2] - b[2]) < 1e-4;
    const lengthFt = len(sub(b, a)) / FT;
    if (sides.length === 2) {
      const mid = scale(add(a, b), 0.5);
      const convex = dot(sub(add(mid, scale(sides[1]!.inward, 0.05)), a), sides[0]!.normal) < 0;
      totals[level ? (convex ? "ridge" : "valley") : convex ? "hip" : "valley"] += lengthFt;
    } else if (sides.length === 1) {
      totals[level ? (sides[0]!.inward[2] > 0 ? "eave" : "headwall") : "rake"] += lengthFt;
    } else {
      totals.nonManifold += lengthFt;
    }
  }
  return totals;
}

/** Sum of the triangle areas of the meshes whose name starts with `prefix` in a binary glTF, in square metres. */
export function glbMeshArea(path: string, prefix: string): number {
  const buf = readFileSync(path);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${path} is not a binary glTF`);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8"));
  const bin = buf.subarray(28 + jsonLen);
  const meshes = gltf.meshes.filter((m: { name: string }) => m.name.startsWith(prefix));
  if (meshes.length !== 1) throw new Error(`${path}: expected one mesh named ${prefix}…, found ${meshes.length}`);
  const view = (i: number) => {
    const acc = gltf.accessors[i];
    const bv = gltf.bufferViews[acc.bufferView];
    return { acc, bv, offset: (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0) };
  };
  let area = 0;
  for (const prim of meshes[0].primitives) {
    const pos = view(prim.attributes.POSITION);
    const stride = pos.bv.byteStride ?? 12;
    const p = (i: number): V3 => [0, 1, 2].map((c) => bin.readFloatLE(pos.offset + i * stride + c * 4)) as V3;
    const idx = view(prim.indices);
    const size = ({ 5121: 1, 5123: 2, 5125: 4 } as Record<number, number>)[idx.acc.componentType];
    const at = (i: number) => (size === 1 ? bin.readUInt8(idx.offset + i) : size === 2 ? bin.readUInt16LE(idx.offset + i * 2) : bin.readUInt32LE(idx.offset + i * 4));
    for (let t = 0; t < idx.acc.count; t += 3) {
      const [a, b, c] = [p(at(t)), p(at(t + 1)), p(at(t + 2))];
      area += len(cross(sub(b, a), sub(c, a))) / 2;
    }
  }
  return area;
}
