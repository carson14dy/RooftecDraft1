import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { localDiskStore, photoKey } from "../../server/blob";

// Sample 2: removing the sample job deletes the files that nothing else names. The local-disk store's delete removes one stored original
// and says whether it was there; it never reaches outside the store's own keys.

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

let root: string;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "rooftec-blob-delete-"));
});
afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

describe("the local-disk blob store's delete", () => {
  const company = randomUUID();

  it("removes a stored original and answers true, then false when it is already gone", async () => {
    const store = localDiskStore(root);
    const bytes = Buffer.concat([Buffer.from("%PDF-1.4\n", "latin1"), randomBytes(500)]);
    const key = await store.put(company, sha(bytes), bytes);
    expect(existsSync(join(root, key))).toBe(true);
    expect(await store.delete(key)).toBe(true);
    expect(existsSync(join(root, key))).toBe(false);
    expect(await store.size(key)).toBeNull();
    expect(await store.delete(key)).toBe(false);
  });

  it("answers false for a key that was never stored, and keeps another file", async () => {
    const store = localDiskStore(root);
    const keep = Buffer.concat([Buffer.from("%PDF-1.4\n", "latin1"), randomBytes(500)]);
    const keptKey = await store.put(company, sha(keep), keep);
    expect(await store.delete(photoKey(company, sha(randomBytes(8))))).toBe(false);
    expect(existsSync(join(root, keptKey))).toBe(true);
  });

  it("refuses a key that is not one of the store's own", async () => {
    const store = localDiskStore(root);
    await expect(store.delete("../outside")).rejects.toThrow(/not a photo key/);
    await expect(store.delete("")).rejects.toThrow(/not a photo key/);
  });
});
