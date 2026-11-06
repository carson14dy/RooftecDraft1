import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Readable } from "node:stream";

/**
 * The blob store for photos (G1, T8). Originals are content-addressed by SHA-256 inside each company's own
 * namespace and are never overwritten (photo-contract.md). A partial upload lives apart until all of its
 * bytes are there and its hash checks out.
 *
 * This file holds the local-disk adapter. The S3-compatible adapter (Cloudflare R2, Backblaze B2) comes with
 * T9's P02 part, once Carson creates those accounts; it implements the same interface.
 */
export interface BlobStore {
  /** Bytes already received for a partial upload (0 when there is none). */
  partialSize(companyId: string, uploadId: string): Promise<number>;
  /** Writes a chunk at an offset of a partial upload, dropping anything after it. */
  writePartial(companyId: string, uploadId: string, offset: number, bytes: Buffer): Promise<void>;
  /** Checks the partial's SHA-256 and moves it into place under its hash. Returns the blob key. */
  commitPartial(companyId: string, uploadId: string, sha256: string): Promise<string>;
  discardPartial(companyId: string, uploadId: string): Promise<void>;
  /** The stored size of a blob, or null when it is missing. */
  size(key: string): Promise<number | null>;
  read(key: string): Readable;
}

export class HashMismatchError extends Error {
  constructor(
    readonly expected: string,
    readonly actual: string,
  ) {
    super(`The upload's SHA-256 is ${actual}, not ${expected}.`);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^companies\/[0-9a-f-]{36}\/photos\/[0-9a-f]{2}\/[0-9a-f]{64}$/;

function checkId(kind: string, id: string): string {
  if (!UUID.test(id)) throw new Error(`blob store: ${kind} must be a UUID`);
  return id.toLowerCase();
}

/** The key an original is stored under: the company's namespace, then its SHA-256. */
export function photoKey(companyId: string, sha256: string): string {
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error("blob store: sha256 must be 64 hex characters");
  return `companies/${checkId("company id", companyId)}/photos/${sha256.slice(0, 2)}/${sha256}`;
}

export function localDiskStore(root: string): BlobStore {
  const partial = (companyId: string, id: string) =>
    join(root, "partial", checkId("company id", companyId), `${checkId("upload id", id)}.part`);
  const keyPath = (key: string) => {
    if (!KEY.test(key)) throw new Error("blob store: not a photo key");
    return join(root, key);
  };
  return {
    async partialSize(companyId, id) {
      try {
        return (await stat(partial(companyId, id))).size;
      } catch {
        return 0;
      }
    },
    async writePartial(companyId, id, offset, bytes) {
      const file = partial(companyId, id);
      await mkdir(dirname(file), { recursive: true });
      // "a+" would ignore the offset; open read-write, creating the file when it is new.
      const handle = await open(file, "r+").catch(() => open(file, "w+"));
      try {
        await handle.write(bytes, 0, bytes.length, offset);
        await handle.truncate(offset + bytes.length);
      } finally {
        await handle.close();
      }
    },
    async commitPartial(companyId, id, sha256) {
      const file = partial(companyId, id);
      const hash = createHash("sha256");
      await new Promise<void>((resolve, reject) => {
        createReadStream(file)
          .on("data", (d) => hash.update(d))
          .on("end", () => resolve())
          .on("error", reject);
      });
      const actual = hash.digest("hex");
      if (actual !== sha256) throw new HashMismatchError(sha256, actual);
      const key = photoKey(companyId, sha256);
      const target = keyPath(key);
      if ((await stat(target).catch(() => null))?.isFile()) {
        await rm(file, { force: true }); // the same bytes are already stored: never overwrite an original
      } else {
        const handle = await open(file, "r+");
        try {
          await handle.sync(); // on disk before it is renamed into place
        } finally {
          await handle.close();
        }
        await mkdir(dirname(target), { recursive: true });
        await rename(file, target);
      }
      return key;
    },
    async discardPartial(companyId, id) {
      await rm(partial(companyId, id), { force: true });
    },
    async size(key) {
      try {
        return (await stat(keyPath(key))).size;
      } catch {
        return null;
      }
    },
    read(key) {
      return createReadStream(keyPath(key));
    },
  };
}

/** The configured store: BLOB_DIR, or ./data/blobs beside the app. */
export function blobStoreFromEnv(env: NodeJS.ProcessEnv = process.env): BlobStore {
  return localDiskStore(env.BLOB_DIR ?? join(process.cwd(), "data", "blobs"));
}
