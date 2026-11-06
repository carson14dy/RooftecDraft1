import { Readable, Writable } from "node:stream";

import { describe, expect, it } from "vitest";

import { strFromU8, unzipSync } from "fflate";

import { EXPORT_PART_BYTES, type ExportPlan, slicePhotos, streamExport } from "../../server/export";

// The export streams photo originals to the browser (T9). A download the client abandons must end the stream
// and close the original's file, not wait forever for the client to read more.
const MB = 1024 * 1024;

function plan(size: number, durable = false): ExportPlan {
  return {
    exportId: "00000000-0000-4000-8000-000000000001",
    fileName: "rooftec-export-test.zip",
    createdAt: new Date("2026-11-06T12:00:00Z"),
    companyName: "Test Roofing",
    part: 1,
    parts: 1,
    files: [{ path: "csv/company.csv", bytes: new TextEncoder().encode("id,name\r\n1,Test Roofing\r\n") }],
    fileEntries: [],
    photos: [{ id: "p1", path: "photos/x/before_work/p1.jpg", blobKey: "k", size, sha256: "0".repeat(64), durable }],
    manifest: {},
  };
}

/** A store whose one original is `size` bytes, read in 64 KiB pieces; it reports when the read is destroyed. */
function store(size: number) {
  const state = { destroyed: false };
  return {
    state,
    size: async () => size,
    read: () => {
      let sent = 0;
      const r = new Readable({
        read() {
          if (sent >= size) return this.push(null);
          const n = Math.min(64 * 1024, size - sent);
          sent += n;
          this.push(Buffer.alloc(n, 7));
        },
      });
      r.on("close", () => (state.destroyed = true));
      return r;
    },
  };
}

describe("streamExport", () => {
  it("stops, and closes the original, when the client goes away mid-download", async () => {
    const s = store(8 * MB);
    // A client that reads nothing: the response's buffer fills and the export must wait for it.
    const out = new Writable({ highWaterMark: 16 * 1024, write: () => undefined });
    const done = streamExport(plan(8 * MB), s, out).then(
      () => "resolved",
      (e: Error) => `rejected: ${e.message}`,
    );
    await new Promise((r) => setTimeout(r, 50));
    expect(out.writableNeedDrain).toBe(true);
    out.destroy(); // the browser tab closes
    const outcome = await Promise.race([done, new Promise((r) => setTimeout(() => r("still waiting"), 2000))]);
    expect(outcome).toMatch(/^rejected: the download was closed/);
    await new Promise((r) => setTimeout(r, 20));
    expect(s.state.destroyed).toBe(true);
  });

  it("says where a missing original is: on the phone until it is durable, in the backups after", async () => {
    for (const durable of [false, true]) {
      const chunks: Buffer[] = [];
      const out = new Writable({ write: (c, _e, cb) => (chunks.push(c as Buffer), cb()) });
      const finished = new Promise((r) => out.on("finish", r));
      await streamExport(plan(1000, durable), { size: async () => null, read: () => Readable.from([]) }, out);
      await finished;
      const manifest = JSON.parse(strFromU8(unzipSync(new Uint8Array(Buffer.concat(chunks)))["manifest.json"]!));
      const why = manifest.leftOut[0].why as string;
      expect(manifest.leftOut[0].what).toMatch(/^1 photo original\(s\): p1$/);
      if (durable) expect(why).toMatch(/in the offsite backups: restore it from there/);
      else expect(why).toMatch(/the phone that took each one still keeps it/);
    }
  });

  it("writes a whole zip to a client that keeps reading", async () => {
    const chunks: Buffer[] = [];
    const out = new Writable({ highWaterMark: 16 * 1024, write: (c, _e, cb) => (chunks.push(c as Buffer), setImmediate(cb)) });
    const finished = new Promise((r) => out.on("finish", r));
    await streamExport(plan(2 * MB), store(2 * MB), out);
    await finished;
    const zip = Buffer.concat(chunks);
    expect(zip.subarray(0, 4).toString("hex")).toBe("504b0304"); // a local file header
    expect(zip.includes(Buffer.from("photos/x/before_work/p1.jpg"))).toBe(true);
    expect(zip.length).toBeGreaterThan(2 * MB);
  });
});

describe("slicePhotos", () => {
  const p = (id: string, size: number) => ({ id, size });
  it("keeps parts below the limit, in order, never splitting a photo", () => {
    const parts = slicePhotos([p("a", 40), p("b", 40), p("c", 40), p("d", 100), p("e", 10)], 100);
    expect(parts.map((x) => x.map((y) => y.id))).toEqual([["a", "b"], ["c"], ["d"], ["e"]]);
  });
  it("gives one part, possibly empty, when everything fits", () => {
    expect(slicePhotos([], 100)).toEqual([[]]);
    expect(slicePhotos([p("a", 5_000_000)])).toHaveLength(1);
    expect(EXPORT_PART_BYTES).toBeLessThan(2 ** 32 - 200_000_000); // room for the records below a zip's 4 GiB
  });
});
