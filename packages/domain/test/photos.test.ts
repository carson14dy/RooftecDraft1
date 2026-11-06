import { describe, expect, it } from "vitest";

import {
  LOW_STORAGE_WARN_BYTES,
  nextChunk,
  parseContentRange,
  PHOTO_CAP_BYTES,
  PHOTO_MAX_BYTES,
  PHOTO_STAGES,
  photoProblems,
  photoTypeMatches,
  sniffPhotoType,
} from "../src";

const bytes = (...parts: Array<number[] | string>) =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe("photo constants (constants.md PHO-1, PHO-3, PHO-4)", () => {
  it("reads 8 GB, 50 MB and 600 MB as decimal bytes", () => {
    expect(PHOTO_CAP_BYTES).toBe(8_000_000_000);
    expect(PHOTO_MAX_BYTES).toBe(50_000_000);
    expect(LOW_STORAGE_WARN_BYTES).toBe(600_000_000);
  });

  it("lists the four required stage photos in order (Dec. 18)", () => {
    expect(Object.keys(PHOTO_STAGES)).toEqual(["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"]);
  });
});

describe("sniffPhotoType", () => {
  it("recognizes JPEG, PNG, WebP, HEIC and HEIF by their first bytes", () => {
    expect(sniffPhotoType(bytes([0xff, 0xd8, 0xff, 0xe1]))).toBe("image/jpeg");
    expect(sniffPhotoType(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(sniffPhotoType(bytes("RIFF", [1, 2, 3, 4], "WEBP"))).toBe("image/webp");
    expect(sniffPhotoType(bytes([0, 0, 0, 24], "ftyp", "heic"))).toBe("image/heic");
    expect(sniffPhotoType(bytes([0, 0, 0, 24], "ftyp", "mif1"))).toBe("image/heif");
  });

  it("rejects everything else, and too few bytes", () => {
    expect(sniffPhotoType(bytes("%PDF-1.7"))).toBeNull();
    expect(sniffPhotoType(bytes("GIF89a"))).toBeNull();
    expect(sniffPhotoType(bytes([0, 0, 0, 24], "ftyp", "isom"))).toBeNull(); // an MP4 video
    expect(sniffPhotoType(bytes([0xff, 0xd8]))).toBeNull();
    expect(sniffPhotoType(new Uint8Array())).toBeNull();
  });

  it("matches a declared type, treating HEIC and HEIF as one container", () => {
    expect(photoTypeMatches("image/jpeg", bytes([0xff, 0xd8, 0xff, 0xdb]))).toBe(true);
    expect(photoTypeMatches("image/png", bytes([0xff, 0xd8, 0xff, 0xdb]))).toBe(false);
    expect(photoTypeMatches("image/heif", bytes([0, 0, 0, 24], "ftyp", "heic"))).toBe(true);
    expect(photoTypeMatches("image/jpeg", bytes("%PDF-1.7 and more"))).toBe(false);
  });
});

describe("photoProblems", () => {
  const ok = { mime: "image/jpeg", sizeBytes: 4_000_000, sha256: "a".repeat(64), stage: "before_work" };

  it("passes a normal phone photo", () => expect(photoProblems(ok)).toEqual([]));

  it("names each problem", () => {
    expect(photoProblems({ ...ok, mime: "application/pdf" }).map((p) => p.field)).toEqual(["mime"]);
    expect(photoProblems({ ...ok, sizeBytes: 0 }).map((p) => p.field)).toEqual(["size"]);
    expect(photoProblems({ ...ok, sizeBytes: PHOTO_MAX_BYTES })).toEqual([]);
    expect(photoProblems({ ...ok, sizeBytes: PHOTO_MAX_BYTES + 1 })[0]?.message).toMatch(/50 MB/);
    expect(photoProblems({ ...ok, sha256: "abc" }).map((p) => p.field)).toEqual(["sha256"]);
    expect(photoProblems({ ...ok, stage: "lunch" }).map((p) => p.field)).toEqual(["stage"]);
  });
});

describe("resumable upload arithmetic", () => {
  it("walks a photo in chunks from the server's offset", () => {
    expect(nextChunk(0, 2_500_000, 1_048_576)).toEqual({ start: 0, end: 1_048_576 });
    expect(nextChunk(2_097_152, 2_500_000, 1_048_576)).toEqual({ start: 2_097_152, end: 2_500_000 });
    expect(nextChunk(2_500_000, 2_500_000, 1_048_576)).toBeNull();
    expect(() => nextChunk(2_500_001, 2_500_000, 1_048_576)).toThrow();
    expect(() => nextChunk(-1, 10, 4)).toThrow();
  });

  it("parses Content-Range and refuses malformed or out-of-order ranges", () => {
    expect(parseContentRange("bytes 0-1048575/2500000")).toEqual({ start: 0, end: 1_048_575, total: 2_500_000 });
    expect(parseContentRange("bytes 5-4/10")).toBeNull();
    expect(parseContentRange("bytes 0-10/10")).toBeNull();
    expect(parseContentRange("bytes */10")).toBeNull();
    expect(parseContentRange("bytes=0-9/10")).toBeNull();
    expect(parseContentRange(undefined)).toBeNull();
  });
});
