import { Readable, Writable } from "node:stream";

import { describe, expect, it } from "vitest";

import { type ExportPlan, streamExport } from "../../server/export";

// The export streams photo originals to the browser (T9). A download the client abandons must end the stream
// and close the original's file, not wait forever for the client to read more.
const MB = 1024 * 1024;

function plan(size: number): ExportPlan {
  return {
    exportId: "00000000-0000-4000-8000-000000000001",
    fileName: "rooftec-export-test.zip",
    createdAt: new Date("2026-11-06T12:00:00Z"),
    companyName: "Test Roofing",
    part: 1,
    parts: 1,
    files: [{ path: "csv/company.csv", bytes: new TextEncoder().encode("id,name\r\n1,Test Roofing\r\n") }],
    fileEntries: [],
    photos: [{ id: "p1", path: "photos/x/before_work/p1.jpg", blobKey: "k", size, sha256: "0".repeat(64) }],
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
