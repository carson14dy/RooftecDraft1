import { createHash } from "node:crypto";
import { Writable } from "node:stream";

import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { HttpError } from "../../server/authorize";
import { assertFits, csvOf, documentFileName, extOf, fileCell, manifestFiles, projectDir, safeSegment, sortedRows, stableJson, ZipWriter } from "../../server/bundle-export";

// The project bundle's pure parts (docs/briefs/sample7-export-bundle.md): names, the $file cell, stable JSON, ordering, the size refusal, the zip writer.

const sink = () => {
  const chunks: Buffer[] = [];
  const out = new Writable({ write: (c: Buffer, _e, cb) => (chunks.push(c), cb()) });
  return { out, bytes: () => Buffer.concat(chunks) };
};

describe("bundle names", () => {
  it("makes a safe path segment and the job folder from the job number", () => {
    expect(safeSegment("../../etc/passwd")).toBe("etc-passwd");
    expect(safeSegment("a b/c\\d.json")).toBe("a-b-c-d.json");
    expect(safeSegment("")).toBe("file");
    expect(projectDir(90001)).toBe("projects/P-90001");
  });
  it("names a document by kind, date and the first 8 of its id", () => {
    expect(documentFileName("cancellation_notice", "2026-07-20T10:00:00.000Z", "0123456789ab", "pdf")).toBe("cancellation_notice-2026-07-20-01234567.pdf");
  });
  it("maps media types to extensions", () => {
    expect(extOf("application/vnd.rooftec-studio+json")).toBe("rooftec.json");
    expect(extOf("model/gltf-binary")).toBe("glb");
    expect(extOf("application/json")).toBe("json");
    expect(extOf("image/jpeg")).toBe("jpg");
    expect(extOf(null)).toBe("bin");
  });
});

describe("bundle data", () => {
  it("replaces a binary cell with its path, hash and size", () => {
    const bytes = new Uint8Array([1, 2, 3]);
    expect(fileCell("signatures/x.pdf", bytes)).toEqual({ $file: "signatures/x.pdf", sha256: createHash("sha256").update(bytes).digest("hex"), bytes: 3 });
  });
  it("writes JSON with sorted keys at every depth, so the same data is the same bytes", () => {
    const a = stableJson({ b: 1, a: { d: [{ z: 1, y: 2 }], c: null }, when: new Date("2026-12-16T00:00:00Z") });
    const b = stableJson({ when: new Date("2026-12-16T00:00:00Z"), a: { c: null, d: [{ y: 2, z: 1 }] }, b: 1 });
    expect(a).toBe(b);
    expect(a.indexOf('"a"')).toBeLessThan(a.indexOf('"b"'));
    expect(a).toContain('"when": "2026-12-16T00:00:00.000Z"');
    expect(a.endsWith("}\n")).toBe(true);
  });
  it("sorts rows by id as text, and files by path", () => {
    expect(sortedRows([{ id: "b" }, { id: "a" }, { id: "c" }]).map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(manifestFiles([{ path: "z", bytes: 1, sha256: "x" }, { path: "a/b", bytes: 2, sha256: "y" }]).map((e) => e.path)).toEqual(["a/b", "z"]);
  });
  it("escapes a cell that starts like a formula", () => {
    expect(csvOf(["a", "b"], [{ a: "=1+1", b: null }, { a: "x,y", b: 5 }])).toBe("a,b\r\n'=1+1,\r\n\"x,y\",5\r\n");
  });
});

describe("the size refusal", () => {
  it("refuses a bundle past one zip, in plain words, before anything is written", () => {
    expect(() => assertFits(10, 100)).not.toThrow();
    expect(() => assertFits(101, 100)).toThrow(HttpError);
    try {
      assertFits(101, 100);
    } catch (e) {
      expect(e).toMatchObject({ status: 413, code: "too_large", message: "The bundle is too big for one zip. Choose fewer projects." });
    }
  });
});

describe("the zip writer", () => {
  const build = async () => {
    const s = sink();
    const zip = new ZipWriter(s.out, new Date("2026-12-16T12:00:00Z"));
    await zip.small("a.txt", "hello");
    await zip.stream("b.bin", (async function* () {
      yield Buffer.from([1, 2]);
      yield Buffer.from([3]);
    })());
    await zip.end();
    return { zip, bytes: s.bytes() };
  };
  it("holds each file, hashes what it writes, and is the same bytes twice", async () => {
    const one = await build();
    const two = await build();
    expect(one.bytes.equals(two.bytes)).toBe(true);
    const files = unzipSync(new Uint8Array(one.bytes));
    expect(Buffer.from(files["a.txt"]!).toString()).toBe("hello");
    expect([...files["b.bin"]!]).toEqual([1, 2, 3]);
    expect(one.zip.entries.map((e) => [e.path, e.bytes])).toEqual([["a.txt", 5], ["b.bin", 3]]);
    expect(one.zip.entries[1]!.sha256).toBe(createHash("sha256").update(Buffer.from([1, 2, 3])).digest("hex"));
    expect(one.zip.written).toBe(one.bytes.length);
  });
});
