// PNG reading and writing for the pixel gate (A3; plan 1.5), with node:zlib only: no image package.
//
// It reads what the browser's screenshot writes: 8-bit, non-interlaced, truecolour (RGB) or truecolour with alpha
// (RGBA). Every pixel comes back as four bytes, RGBA. Anything else is refused by name, never guessed.
import { deflateSync, inflateSync } from "node:zlib";

export type Image = { width: number; height: number; data: Buffer };

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Decodes a PNG into RGBA pixels. */
export function decodePng(file: Buffer): Image {
  if (file.length < 8 || !file.subarray(0, 8).equals(SIGNATURE)) throw new Error("not a PNG file");
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Buffer[] = [];
  for (let at = 8; at < file.length; ) {
    const len = file.readUInt32BE(at);
    const type = file.toString("latin1", at + 4, at + 8);
    const body = file.subarray(at + 8, at + 8 + len);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const [depth, colour, , , interlace] = [body[8], body[9], body[10], body[11], body[12]];
      if (depth !== 8) throw new Error(`PNG bit depth ${depth} is not read (8 only)`);
      if (interlace !== 0) throw new Error("an interlaced PNG is not read");
      if (colour === 2) channels = 3;
      else if (colour === 6) channels = 4;
      else throw new Error(`PNG colour type ${colour} is not read (2 and 6 only)`);
    } else if (type === "IDAT") idat.push(body);
    else if (type === "IEND") break;
    at += 12 + len;
  }
  if (!width || !height || !channels) throw new Error("PNG has no IHDR");
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length !== height * (stride + 1)) throw new Error("PNG data has the wrong length");
  const out = Buffer.alloc(width * height * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? line[i - channels]! : 0;
      const b = prev[i]!;
      const c = i >= channels ? prev[i - channels]! : 0;
      const x = line[i]!;
      if (filter === 1) line[i] = (x + a) & 255;
      else if (filter === 2) line[i] = (x + b) & 255;
      else if (filter === 3) line[i] = (x + ((a + b) >> 1)) & 255;
      else if (filter === 4) line[i] = (x + paeth(a, b, c)) & 255;
      else if (filter !== 0) throw new Error(`PNG filter ${filter} is not known`);
    }
    for (let px = 0; px < width; px++) {
      const o = (y * width + px) * 4;
      out[o] = line[px * channels]!;
      out[o + 1] = line[px * channels + 1]!;
      out[o + 2] = line[px * channels + 2]!;
      out[o + 3] = channels === 4 ? line[px * channels + 3]! : 255;
    }
    prev = line;
  }
  return { width, height, data: out };
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, crc]);
}

/** Encodes RGBA pixels as a PNG (used for the difference picture a failed comparison leaves behind). */
export function encodePng(img: Image): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.width, 0);
  ihdr.writeUInt32BE(img.height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc(img.height * (img.width * 4 + 1));
  for (let y = 0; y < img.height; y++) img.data.copy(raw, y * (img.width * 4 + 1) + 1, y * img.width * 4, (y + 1) * img.width * 4);
  return Buffer.concat([SIGNATURE, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** A rectangle in CSS pixels (the gate shoots at device scale 1, so one CSS pixel is one picture pixel). */
export type Box = { x: number; y: number; w: number; h: number };

export type Comparison = { width: number; height: number; different: number; masked: number; sizeDiffers: boolean; diff: Image | null };

/**
 * Compares two pictures with zero tolerance: a pixel differs when any of its four bytes differs. Pixels inside a
 * `mask` box (an allowed-differences line with Carson's dated line) are not counted, and are counted as masked.
 * Pictures of different sizes differ everywhere. The difference picture is the expected picture faded, with each
 * different pixel in solid magenta.
 */
export function compareImages(expected: Image, actual: Image, masks: Box[] = []): Comparison {
  if (expected.width !== actual.width || expected.height !== actual.height) {
    return { width: actual.width, height: actual.height, different: Math.max(expected.width * expected.height, actual.width * actual.height), masked: 0, sizeDiffers: true, diff: null };
  }
  const { width, height } = expected;
  const inMask = (x: number, y: number) => masks.some((m) => x >= m.x && x < m.x + m.w && y >= m.y && y < m.y + m.h);
  const diff = Buffer.alloc(width * height * 4);
  let different = 0;
  let masked = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const same = expected.data[o] === actual.data[o] && expected.data[o + 1] === actual.data[o + 1] && expected.data[o + 2] === actual.data[o + 2] && expected.data[o + 3] === actual.data[o + 3];
      if (!same && masks.length && inMask(x, y)) {
        masked++;
        diff[o] = 0;
        diff[o + 1] = 160;
        diff[o + 2] = 255;
        diff[o + 3] = 255;
      } else if (!same) {
        different++;
        diff[o] = 255;
        diff[o + 1] = 0;
        diff[o + 2] = 255;
        diff[o + 3] = 255;
      } else {
        const g = Math.round(255 - (255 - (expected.data[o]! * 0.3 + expected.data[o + 1]! * 0.59 + expected.data[o + 2]! * 0.11)) * 0.25);
        diff[o] = g;
        diff[o + 1] = g;
        diff[o + 2] = g;
        diff[o + 3] = 255;
      }
    }
  }
  return { width, height, different, masked, sizeDiffers: false, diff: { width, height, data: diff } };
}
