import { deflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { Grib2Error, readMrmsGrib2 } from "../../server/storm/grib2";

// MX3: the MRMS GRIB2 reader, against synthetic files built here in MRMS's layout (template 3.0, 5.41, no bitmap).
// No NOAA file is committed; the reader was also checked by hand on a real daily file (docs/tasks/mx-storms.md).

interface Synthetic {
  ni: number;
  nj: number;
  lat1: number;
  lon1: number; // 0–360, as GRIB writes it
  d: number;
  /** Raw packed samples X, row 0 north. */
  samples: (x: number, y: number) => number;
  R?: number;
  E?: number;
  D?: number;
  category?: number;
  parameter?: number;
  /** PNG filter per row (0 none, 1 sub, 2 up, 3 average, 4 Paeth). */
  filter?: (y: number) => number;
}

function u32(n: number) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
}
function s32(n: number) {
  return u32(n < 0 ? (0x80000000 | -n) >>> 0 : n);
}
function u16(n: number) {
  const b = Buffer.alloc(2);
  b.writeUInt16BE(n);
  return b;
}
function s16(n: number) {
  return u16(n < 0 ? 0x8000 | -n : n);
}
function section(num: number, body: Buffer) {
  return Buffer.concat([u32(body.length + 5), Buffer.from([num]), body]);
}

function png(width: number, height: number, sample: (x: number, y: number) => number, filter: (y: number) => number) {
  const stride = width * 2;
  const rows: Buffer[] = [];
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const line = Buffer.alloc(stride);
    for (let x = 0; x < width; x++) line.writeUInt16BE(sample(x, y), x * 2);
    const f = filter(y);
    const out = Buffer.alloc(stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= 2 ? line[i - 2]! : 0;
      const b = prev[i]!;
      const c = i >= 2 ? prev[i - 2]! : 0;
      const pred = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? paeth(a, b, c) : 0;
      out[i] = (line[i]! - pred) & 0xff;
    }
    rows.push(Buffer.from([f]), out);
    prev = line;
  }
  const chunk = (type: string, data: Buffer) => Buffer.concat([u32(data.length), Buffer.from(type, "ascii"), data, u32(0)]);
  const ihdr = Buffer.concat([u32(width), u32(height), Buffer.from([16, 0, 0, 0, 0])]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}
function paeth(a: number, b: number, c: number) {
  const pa = Math.abs(b - c);
  const pb = Math.abs(a - c);
  const pc = Math.abs(a + b - 2 * c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function grib(s: Synthetic) {
  const s1 = Buffer.concat([u16(161), u16(0), Buffer.from([2, 1, 0]), u16(2025), Buffer.from([7, 10, 12, 0, 0, 0, 0])]);
  const t30 = Buffer.concat([
    Buffer.from([6, 0]), u32(0), Buffer.from([0]), u32(0), Buffer.from([0]), u32(0),
    u32(s.ni), u32(s.nj), u32(0), u32(0xffffffff),
    s32(Math.round(s.lat1 * 1e6)), s32(Math.round(s.lon1 * 1e6)), Buffer.from([48]),
    s32(Math.round((s.lat1 - (s.nj - 1) * s.d) * 1e6)), s32(Math.round((s.lon1 + (s.ni - 1) * s.d) * 1e6)),
    u32(Math.round(s.d * 1e6)), u32(Math.round(s.d * 1e6)), Buffer.from([0]),
  ]);
  const s3 = Buffer.concat([Buffer.from([0]), u32(s.ni * s.nj), Buffer.from([0, 0]), u16(0), t30]);
  const s4 = Buffer.concat([u16(0), u16(0), Buffer.from([s.category ?? 3, s.parameter ?? 34]), Buffer.alloc(24)]);
  const R = Buffer.alloc(4);
  R.writeFloatBE(s.R ?? -30);
  const s5 = Buffer.concat([u32(s.ni * s.nj), u16(41), R, s16(s.E ?? 0), s16(s.D ?? 1), Buffer.from([16, 0])]);
  const s7 = png(s.ni, s.nj, s.samples, s.filter ?? ((y) => y % 5));
  const body = Buffer.concat([section(1, s1), section(3, s3), section(4, s4), section(5, s5), section(6, Buffer.from([255])), section(7, s7), Buffer.from("7777")]);
  const head = Buffer.concat([Buffer.from("GRIB"), Buffer.from([0, 0, 209, 2]), Buffer.alloc(8)]);
  head.writeBigUInt64BE(BigInt(head.length + body.length), 8);
  return Buffer.concat([head, body]);
}

// A 40 × 30 grid at 0.01°, north-west corner 43.70 N, 96.95 W (263.05 E): mm = (X − 30) / 10.
const base: Synthetic = { ni: 40, nj: 30, lat1: 43.7, lon1: 263.05, d: 0.01, samples: (x, y) => 30 + x * 7 + y * 3 };

describe("the MRMS GRIB2 reader", () => {
  it("reads the valid time, the field and the grid", () => {
    const f = readMrmsGrib2(grib(base), { west: -97, south: 43, east: -96, north: 44 });
    expect(f.validAt).toBe("2025-07-10T12:00:00.000Z");
    expect([f.discipline, f.category, f.parameter]).toEqual([209, 3, 34]);
    expect(f.grid).toMatchObject({ ni: 40, nj: 30, lat1: 43.7, di: 0.01, dj: 0.01 });
    expect(f.grid.lon1).toBeCloseTo(-96.95, 6);
  });

  it("keeps only the crop, with values Y = (R + X·2^E) / 10^D, through every PNG filter", () => {
    const f = readMrmsGrib2(grib(base), { west: -96.9, south: 43.6, east: -96.85, north: 43.65 });
    // Rows 5..10 (43.65 → 43.60), columns 5..10 (−96.90 → −96.85).
    expect([f.crop.rows, f.crop.cols]).toEqual([6, 6]);
    expect(f.crop.north).toBeCloseTo(43.65, 6);
    expect(f.crop.west).toBeCloseTo(-96.9, 6);
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        const x = 5 + c;
        const y = 5 + r;
        expect(f.crop.values[r * 6 + c]).toBeCloseTo((30 + x * 7 + y * 3 - 30) / 10, 4);
      }
    }
  });

  it("returns MRMS's −1 (no MESH) and −3 (no coverage) as written, apart from a real zero", () => {
    // R = −30 and D = 1, as MRMS writes them: X = 20 packs −1, X = 0 packs −3, X = 30 packs 0.
    const codes: Synthetic = { ...base, samples: (x) => (x === 0 ? 20 : x === 1 ? 0 : 30) };
    const f = readMrmsGrib2(grib(codes), { west: -96.95, south: 43.69, east: -96.93, north: 43.7 });
    expect(Array.from(f.crop.values.slice(0, 3))).toEqual([-1, -3, 0]);
  });

  it("refuses a file that is not MESH, not GRIB2, or cut short, rather than reading a guess", () => {
    expect(() => readMrmsGrib2(grib({ ...base, parameter: 35 }), { west: -97, south: 43, east: -96, north: 44 })).toThrow(Grib2Error);
    expect(() => readMrmsGrib2(Buffer.from("GRIB\0\0\xd1\x01" + "\0".repeat(8), "binary"), { west: -97, south: 43, east: -96, north: 44 })).toThrow(/edition/);
    const whole = grib(base);
    expect(() => readMrmsGrib2(whole.subarray(0, whole.length - 200), { west: -97, south: 43, east: -96, north: 44 })).toThrow(Grib2Error);
    expect(() => readMrmsGrib2(whole, { west: -90, south: 30, east: -89, north: 31 })).toThrow(/outside/);
  });
});
