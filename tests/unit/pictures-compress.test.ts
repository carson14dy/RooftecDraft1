// The picture tools (Carson, 2026-11-29: oxipng, "confirm ... that no pixel changed"): the pixel comparison of
// scripts/pictures-same.mjs and the lossless flag list of scripts/pictures-compress.mjs. Synthetic pixels only.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

import { describe, expect, it, vi } from "vitest";

// @ts-expect-error: plain JavaScript module without type declarations
import { comparePngBytes, main as picturesSame } from "../../scripts/pictures-same.mjs";
// @ts-expect-error: plain JavaScript module without type declarations
import { FLAGS, findOxipng, isPlainPngName } from "../../scripts/pictures-compress.mjs";
import { encodePng } from "../visual/png";

const img = (px: number[][], width = 2, height = 2) => ({ width, height, data: Buffer.from(px.flat()) });
const base = [
  [1, 2, 3, 255],
  [4, 5, 6, 255],
  [7, 8, 9, 255],
  [10, 11, 12, 255],
];

/** The same pixels as RGBA, written with no filtering and a different deflate level than encodePng's. */
function other(i: { width: number; height: number; data: Buffer }): Buffer {
  const rows: Buffer[] = [];
  for (let y = 0; y < i.height; y++) rows.push(Buffer.concat([Buffer.from([0]), i.data.subarray(y * i.width * 4, (y + 1) * i.width * 4)]));
  const png = encodePng(i);
  // Keep encodePng's signature and IHDR, and write a stored (level 0) IDAT of unfiltered rows.
  const idat = deflateSync(Buffer.concat(rows), { level: 0 });
  const head = png.subarray(0, 8 + 25); // signature + IHDR chunk
  const chunk = (type: string, body: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(body.length);
    const t = Buffer.concat([Buffer.from(type, "latin1"), body]);
    return Buffer.concat([len, t, Buffer.from(crc(t))]);
  };
  return Buffer.concat([head, chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

function crc(buf: Buffer): Uint8Array {
  let c = 0xffffffff;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  const out = Buffer.alloc(4);
  out.writeUInt32BE((c ^ 0xffffffff) >>> 0);
  return out;
}

describe("pictures-same: the pixel comparison", () => {
  it("same pixels in a differently compressed file: 0 different", () => {
    const a = encodePng(img(base));
    const b = other(img(base));
    expect(a.equals(b)).toBe(false);
    expect(comparePngBytes(a, b)).toEqual({ sizeDiffers: false, different: 0 });
  });

  it("one changed pixel (one byte of it): 1 different", () => {
    const changed = base.map((p) => [...p]);
    changed[3]![1] = 99;
    expect(comparePngBytes(encodePng(img(base)), other(img(changed)))).toEqual({ sizeDiffers: false, different: 1 });
  });

  it("a changed alpha value counts, and a different size is reported", () => {
    const alpha = base.map((p) => [...p]);
    alpha[0]![3] = 254;
    expect(comparePngBytes(encodePng(img(base)), encodePng(img(alpha))).different).toBe(1);
    expect(comparePngBytes(encodePng(img(base)), encodePng(img(base.slice(0, 2), 2, 1))).sizeDiffers).toBe(true);
  });
});

describe("pictures-compress: lossless flags only", () => {
  it("uses no flag that changes pixels or alpha", () => {
    for (const bad of ["-a", "--alpha", "--scale16", "-i", "--interlace", "--fast"]) expect(FLAGS).not.toContain(bad);
    expect(FLAGS).toEqual(expect.arrayContaining(["-o", "max", "--strip", "safe"]));
  });

  it("finds oxipng by OXIPNG, and reports none when it is not there", () => {
    expect(findOxipng({ OXIPNG: "/nonexistent/oxipng" })).toBeNull();
    expect(findOxipng({ PATH: "/nonexistent" })).toBeNull();
  });
});

describe("pictures-same: an empty comparison is not a pass", () => {
  const quiet = () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    return () => (spy.mockRestore(), err.mockRestore());
  };
  const folder = () => mkdtempSync(join(tmpdir(), "pictures-same-"));

  it("exits 1 when the old folder has no PNGs, and 0 for identical folders", () => {
    const a = folder();
    const b = folder();
    const restore = quiet();
    try {
      writeFileSync(join(b, "x.png"), encodePng(img(base)));
      expect(picturesSame(a, b)).toBe(1);
      writeFileSync(join(a, "x.png"), encodePng(img(base)));
      expect(picturesSame(a, b)).toBe(0);
    } finally {
      restore();
      rmSync(a, { recursive: true, force: true });
      rmSync(b, { recursive: true, force: true });
    }
  });

  it("exits 1 when no file could be compared", () => {
    const a = folder();
    const b = folder();
    const restore = quiet();
    try {
      writeFileSync(join(a, "x.png"), encodePng(img(base)));
      mkdirSync(join(b, "keep"));
      expect(picturesSame(a, b)).toBe(1);
    } finally {
      restore();
      rmSync(a, { recursive: true, force: true });
      rmSync(b, { recursive: true, force: true });
    }
  });
});

describe("pictures-compress: manifest file names", () => {
  it("accepts a plain .png basename only", () => {
    expect(isPlainPngName("a-b_1.png")).toBe(true);
    for (const bad of ["../x.png", "a/b.png", "a\\b.png", "..png", "x..y.png", "x.jpg", "x", "", "/etc/x.png", 5, undefined]) {
      expect(isPlainPngName(bad)).toBe(false);
    }
  });
});
