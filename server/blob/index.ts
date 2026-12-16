import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";

import { checkId, HashMismatchError, KEY, photoKey } from "./shared";
import type { BlobStore } from "./shared";
import { s3Store } from "./s3";

export * from "./shared";

/**
 * The blob store for photos (G1, T8). Originals are content-addressed by SHA-256 inside each company's own
 * namespace and are never overwritten (photo-contract.md). A partial upload lives apart until all of its
 * bytes are there and its hash checks out.
 *
 * This file holds the local-disk adapter and chooses the store. The S3 adapter (./s3.ts, A52b) implements the
 * same interface for the private AWS bucket, with upload links signed by the server's own role.
 */
export function localDiskStore(root: string): BlobStore {
  const partial = (companyId: string, id: string) =>
    join(root, "partial", checkId("company id", companyId), `${checkId("upload id", id)}.part`);
  const keyPath = (key: string) => {
    if (!KEY.test(key)) throw new Error("blob store: not a photo key");
    return join(root, key);
  };
  const store: BlobStore = {
    kind: "disk",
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
    async commitPartial(companyId, id, sha256, areaId) {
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
      const key = photoKey(companyId, sha256, areaId);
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
    async put(companyId, sha256, bytes, areaId) {
      // A partial of its own, checked and moved into place the way a photo's last chunk is; a failed check leaves nothing behind.
      const id = randomUUID();
      try {
        await store.writePartial(companyId, id, 0, bytes);
        return await store.commitPartial(companyId, id, sha256, areaId);
      } catch (error) {
        await store.discardPartial(companyId, id).catch(() => undefined);
        throw error;
      }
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
    async delete(key) {
      const file = keyPath(key);
      if (!(await stat(file).catch(() => null))?.isFile()) return false;
      await rm(file, { force: true });
      return true;
    },
    async readHead(key, bytes) {
      const handle = await open(keyPath(key), "r");
      try {
        const buffer = Buffer.alloc(bytes);
        const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
        return buffer.subarray(0, bytesRead);
      } finally {
        await handle.close();
      }
    },
    async stat(key) {
      const file = keyPath(key);
      const size = await stat(file).then((s) => s.size, () => null);
      if (size === null) return null;
      const hash = createHash("sha256");
      await new Promise<void>((resolve, reject) => {
        createReadStream(file)
          .on("data", (d) => hash.update(d))
          .on("end", () => resolve())
          .on("error", reject);
      });
      return { size, sha256: hash.digest("hex"), source: "disk" };
    },
  };
  return store;
}

/**
 * The configured store: the private S3 bucket when PHOTO_BUCKET is set (its region from AWS_REGION; no key is read
 * here, so the AWS library finds the server's role), otherwise BLOB_DIR on disk, or ./data/blobs beside the app.
 * PHOTO_S3_ENDPOINT points the S3 store at a local stand-in; the deploy files never set it.
 */
export function blobStoreFromEnv(env: NodeJS.ProcessEnv = process.env): BlobStore {
  if (env.PHOTO_BUCKET) {
    if (!env.AWS_REGION) throw new Error("PHOTO_BUCKET is set, so AWS_REGION must name the bucket's region.");
    return s3Store({ bucket: env.PHOTO_BUCKET, region: env.AWS_REGION, ...(env.PHOTO_S3_ENDPOINT ? { endpoint: env.PHOTO_S3_ENDPOINT } : {}) });
  }
  return localDiskStore(env.BLOB_DIR ?? join(process.cwd(), "data", "blobs"));
}
