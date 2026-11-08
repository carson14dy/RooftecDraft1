import { inflateSync } from "node:zlib";

/**
 * A reader for NOAA MRMS GRIB2 files (MX3): the MESH hail grids on AWS (`noaa-mrms-pds`). It reads exactly the
 * shape MRMS publishes and refuses anything else rather than guess:
 *  - GRIB edition 2, one field;
 *  - grid template 3.0 (regular latitude/longitude), scanning north to south, west to east;
 *  - data template 5.41 (PNG packing), no bitmap;
 *  - product discipline 209, category 3, parameter 34 (MESH, millimetres) unless the caller asks for another.
 * Values are Y = (R + X·2^E) / 10^D. MRMS writes −1 for "no MESH" and −3 for "no coverage"; they come back as is.
 * Only the rows and columns inside the crop are kept (plan §15: store a box around the service area, not the
 * national grid). Plain TypeScript and Node's zlib: no native library (W9).
 */

export interface Crop {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface MrmsField {
  /** The file's reference time (UTC). For a daily maximum this is the end of its 24-hour window. */
  validAt: string;
  discipline: number;
  category: number;
  parameter: number;
  grid: { ni: number; nj: number; lat1: number; lon1: number; di: number; dj: number };
  crop: { north: number; west: number; rows: number; cols: number; di: number; dj: number; values: Float32Array };
}

export class Grib2Error extends Error {}

const sint32 = (b: Buffer, o: number) => {
  const v = b.readUInt32BE(o);
  return v & 0x80000000 ? -(v & 0x7fffffff) : v;
};
const sint16 = (b: Buffer, o: number) => {
  const v = b.readUInt16BE(o);
  return v & 0x8000 ? -(v & 0x7fff) : v;
};
/** Longitudes in GRIB run 0–360; Rooftec uses −180 to 180. */
const lon180 = (lon: number) => (lon > 180 ? lon - 360 : lon);

export function readMrmsGrib2(file: Buffer, crop: Crop, expect = { discipline: 209, category: 3, parameter: 34 }): MrmsField {
  if (file.length < 16 || file.toString("ascii", 0, 4) !== "GRIB") throw new Grib2Error("not a GRIB file");
  if (file[7] !== 2) throw new Grib2Error(`GRIB edition ${file[7]}, not 2`);
  const discipline = file[6]!;
  const total = Number(file.readBigUInt64BE(8));
  if (total > file.length) throw new Grib2Error("file is cut short");
  const sections = new Map<number, Buffer>();
  let off = 16;
  while (off + 4 <= total) {
    if (file.toString("ascii", off, off + 4) === "7777") break;
    const len = file.readUInt32BE(off);
    const num = file[off + 4]!;
    if (len < 5 || off + len > total) throw new Grib2Error(`section ${num} runs past the file`);
    if (sections.has(num)) throw new Grib2Error("more than one field in the file");
    sections.set(num, file.subarray(off, off + len));
    off += len;
  }
  const s1 = sections.get(1);
  const s3 = sections.get(3);
  const s4 = sections.get(4);
  const s5 = sections.get(5);
  const s6 = sections.get(6);
  const s7 = sections.get(7);
  if (!s1 || !s3 || !s4 || !s5 || !s7) throw new Grib2Error("a required section is missing");

  const validAt = new Date(Date.UTC(s1.readUInt16BE(12), s1[14]! - 1, s1[15]!, s1[16]!, s1[17]!, s1[18]!)).toISOString();
  const category = s4[9]!;
  const parameter = s4[10]!;
  if (s4.readUInt16BE(7) !== 0) throw new Grib2Error(`product template ${s4.readUInt16BE(7)}, not 4.0`);
  if (discipline !== expect.discipline || category !== expect.category || parameter !== expect.parameter) {
    throw new Grib2Error(`field ${discipline}/${category}/${parameter}, not ${expect.discipline}/${expect.category}/${expect.parameter}`);
  }

  if (s3.readUInt16BE(12) !== 0) throw new Grib2Error(`grid template ${s3.readUInt16BE(12)}, not 3.0`);
  const ni = s3.readUInt32BE(30);
  const nj = s3.readUInt32BE(34);
  const lat1 = sint32(s3, 46) / 1e6;
  const lon1 = lon180(sint32(s3, 50) / 1e6);
  const di = s3.readUInt32BE(63) / 1e6;
  const dj = s3.readUInt32BE(67) / 1e6;
  if (s3[71] !== 0) throw new Grib2Error(`scanning mode ${s3[71]}, not 0 (north to south, west to east)`);

  if (s5.readUInt16BE(9) !== 41) throw new Grib2Error(`data template ${s5.readUInt16BE(9)}, not 5.41 (PNG)`);
  const points = s5.readUInt32BE(5);
  const R = s5.readFloatBE(11);
  const E = sint16(s5, 15);
  const D = sint16(s5, 17);
  if (points !== ni * nj) throw new Grib2Error("the point count does not match the grid");
  if (s6 && s6[5] !== 255) throw new Grib2Error("a bitmap is present; MRMS files carry none");

  // Rows and columns inside the crop. Row 0 is the north edge (lat1), column 0 the west edge (lon1).
  const r0 = Math.max(0, Math.ceil((lat1 - crop.north) / dj - 1e-9));
  const r1 = Math.min(nj - 1, Math.floor((lat1 - crop.south) / dj + 1e-9));
  const c0 = Math.max(0, Math.ceil((crop.west - lon1) / di - 1e-9));
  const c1 = Math.min(ni - 1, Math.floor((crop.east - lon1) / di + 1e-9));
  if (r1 < r0 || c1 < c0) throw new Grib2Error("the crop lies outside the grid");
  const rows = r1 - r0 + 1;
  const cols = c1 - c0 + 1;

  const png = readPng(s7.subarray(5));
  if (png.width !== ni || png.height !== nj) throw new Grib2Error("the PNG size does not match the grid");
  const values = new Float32Array(rows * cols);
  const scale = 2 ** E;
  const tenD = 10 ** D;
  png.eachRow((y, sample) => {
    if (y < r0 || y > r1) return y < r1;
    for (let c = 0; c < cols; c++) values[(y - r0) * cols + c] = Math.round(((R + sample(c0 + c) * scale) / tenD) * 1e4) / 1e4;
    return y < r1;
  });
  return {
    validAt,
    discipline,
    category,
    parameter,
    grid: { ni, nj, lat1, lon1, di, dj },
    crop: { north: lat1 - r0 * dj, west: lon1 + c0 * di, rows, cols, di, dj, values },
  };
}

/** A minimal PNG reader for GRIB2's greyscale samples (8 or 16 bits) and 24/32-bit packing: unfilters row by row. */
function readPng(png: Buffer) {
  if (png.length < 8 || png.readUInt32BE(0) !== 0x89504e47) throw new Grib2Error("the data section holds no PNG");
  let p = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let colour = -1;
  const idat: Buffer[] = [];
  while (p + 8 <= png.length) {
    const len = png.readUInt32BE(p);
    const type = png.toString("ascii", p + 4, p + 8);
    const data = png.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      depth = data[8]!;
      colour = data[9]!;
      if (data[12] !== 0) throw new Grib2Error("interlaced PNG is not supported");
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    p += 12 + len;
  }
  const channels = colour === 0 ? 1 : colour === 2 ? 3 : colour === 6 ? 4 : 0;
  if (!channels || (channels === 1 && depth !== 8 && depth !== 16) || (channels > 1 && depth !== 8)) {
    throw new Grib2Error(`PNG colour ${colour} at ${depth} bits is not a GRIB2 packing`);
  }
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = (depth * channels) / 8;
  const stride = width * bpp;
  if (raw.length < height * (stride + 1)) throw new Grib2Error("the PNG data is cut short");
  return {
    width,
    height,
    /** Calls back with each unfiltered row until the callback returns false. */
    eachRow(visit: (y: number, sample: (x: number) => number) => boolean) {
      let prev = Buffer.alloc(stride);
      let cur = Buffer.alloc(stride);
      for (let y = 0; y < height; y++) {
        const at = y * (stride + 1);
        const filter = raw[at]!;
        for (let x = 0; x < stride; x++) {
          const a = x >= bpp ? cur[x - bpp]! : 0;
          const b = prev[x]!;
          const c = x >= bpp ? prev[x - bpp]! : 0;
          let v = raw[at + 1 + x]!;
          if (filter === 1) v += a;
          else if (filter === 2) v += b;
          else if (filter === 3) v += (a + b) >> 1;
          else if (filter === 4) {
            const pa = Math.abs(b - c);
            const pb = Math.abs(a - c);
            const pc = Math.abs(a + b - 2 * c);
            v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          } else if (filter !== 0) throw new Grib2Error(`unknown PNG filter ${filter}`);
          cur[x] = v & 0xff;
        }
        const row = cur;
        const sample =
          channels === 1 && depth === 16
            ? (x: number) => row.readUInt16BE(x * 2)
            : channels === 1
              ? (x: number) => row[x]!
              : channels === 3
                ? (x: number) => (row[x * 3]! << 16) | (row[x * 3 + 1]! << 8) | row[x * 3 + 2]!
                : (x: number) => row.readUInt32BE(x * 4);
        if (!visit(y, sample)) return;
        [prev, cur] = [cur, prev];
      }
    },
  };
}
