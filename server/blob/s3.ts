import { createHash } from "node:crypto";
import { PassThrough, type Readable } from "node:stream";

import { DeleteObjectsCommand, GetObjectCommand, HeadObjectCommand, ListObjectVersionsCommand, PutObjectCommand, type S3Client as S3ClientType, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { CONSTANTS } from "@rooftec/domain/server";

import { type BlobStat, type BlobStore, HashMismatchError, photoKey, UnsupportedOnStoreError, type UploadLink } from "./shared";

/**
 * The S3 photo store (A52b, plan 3.1; photo-contract.md rules 4 and 10). A private bucket; no key of any kind is
 * kept anywhere. The client is built with a region and nothing else, so the AWS library's default chain falls
 * through to the server's own instance role, and an upload link is signed with that role's short-lived credentials.
 *
 *   * The phone asks the app for a link (the app has already checked the person's right, the type, PHO-3 and PHO-1).
 *   * The link is a presigned PUT for exactly one object key, `companies/<company>/photos/<aa>/<sha256>` (`companies/<company>/areas/<area>/photos/<aa>/<sha256>` when the job has an area, A60a), with the
 *     size (content-length), the type (content-type), the SHA-256 (x-amz-checksum-sha256) and if-none-match: * among
 *     its signed headers, so the bucket refuses other bytes and never stores a second version of an original. It lasts PHO-5 (15 minutes).
 *   * Afterwards the app reads the object's size and SHA-256 from the bucket (stat) before it marks the photo synced.
 *   * Reads stream through the app with the role; no download link exists.
 *   * A file the server itself receives (a job file, the model file sent in the POST, a studio file) is written by the app with the
 *     role in one PUT (`put`), with the same SHA-256 and if-none-match guards (owner 8, 2026-12-15: before this, Add file failed here).
 *
 * Nothing here has met a real bucket yet: A53b signs the first real link from a container on the server.
 */

/** PHO-5: how long an upload link lasts, in seconds. Read from the generated constants, never typed here. */
export function uploadLinkLifeSeconds(): number {
  const n = Number(CONSTANTS["PHO-5"].linkLifeSeconds);
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error("constants: PHO-5 is not a whole number of seconds");
  return n;
}

export interface S3StoreOptions {
  bucket: string;
  /** The S3 client. Left out, one is made from `region` alone (credentials from the default chain: the server's role). */
  client?: S3ClientType;
  region?: string;
  /** A local stand-in's address (tests and a local MinIO-style server only; the deploy files never set it). */
  endpoint?: string;
  now?: () => Date;
}

/** The AWS library takes a SHA-256 as base64 of the raw digest. */
export const sha256ToBase64 = (hex: string): string => Buffer.from(hex, "hex").toString("base64");
const base64ToHex = (b64: string): string => Buffer.from(b64, "base64").toString("hex");

/**
 * Missing is 404 only. The server's role may list the photo bucket under companies/ (Carson, 2026-11-29), which makes S3
 * answer a missing object with 404 instead of 403. A 403 is therefore a real denial (a role or policy fault) and is
 * thrown, so the app answers 503 store_unavailable instead of "not there".
 */
const isMissing = (error: unknown): boolean => {
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return e?.name === "NotFound" || e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404;
};

/** 412: the if-none-match: * guard found an object already under the key. */
const isPreconditionFailed = (error: unknown): boolean => {
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return e?.name === "PreconditionFailed" || e?.$metadata?.httpStatusCode === 412;
};

/** 409: S3 refused a conditional PUT because another one to the same key was in progress. */
const isConditionalConflict = (error: unknown): boolean => {
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return e?.name === "ConditionalRequestConflict" || e?.$metadata?.httpStatusCode === 409;
};
const CONFLICT_RETRY_MS = 250;

export function s3Store(options: S3StoreOptions): BlobStore {
  const { bucket } = options;
  const now = options.now ?? (() => new Date());
  const client =
    options.client ??
    new S3Client({
      region: options.region,
      // The link carries the one checksum we choose (SHA-256); the library must not add a CRC32 of its own to it.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      ...(options.endpoint ? { endpoint: options.endpoint, forcePathStyle: true } : {}),
    });

  const unsupported = (what: string) => new UnsupportedOnStoreError(`The S3 photo store has no ${what}: photos go through an upload link, and files the server receives through put.`);

  async function stat(key: string): Promise<BlobStat | null> {
    let head;
    try {
      head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key, ChecksumMode: "ENABLED" }));
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
    const size = Number(head.ContentLength);
    // The bucket verified this digest against the bytes it received (the link signed it), so it is the object's own.
    // A composite (multipart) checksum is not a digest of the whole object; fall through to reading it back.
    if (head.ChecksumSHA256 && head.ChecksumType !== "COMPOSITE") return { size, sha256: base64ToHex(head.ChecksumSHA256), source: "bucket" };
    const hash = createHash("sha256");
    for await (const part of read(key)) hash.update(part as Buffer);
    return { size, sha256: hash.digest("hex"), source: "read_back" };
  }

  function read(key: string, range?: { start: number; end: number }): Readable {
    const out = new PassThrough();
    client
      .send(new GetObjectCommand({ Bucket: bucket, Key: key, ...(range ? { Range: `bytes=${range.start}-${range.end}` } : {}) }))
      .then((res) => {
        const body = res.Body as Readable | undefined;
        if (!body || typeof body.pipe !== "function") throw new Error("S3 answered without a body.");
        body.on("error", (e) => out.destroy(e));
        body.pipe(out);
      })
      .catch((e) => out.destroy(e));
    return out;
  }

  return {
    kind: "s3",
    async partialSize() {
      return 0; // a cut upload starts again from the first byte (photo-contract.md rule 4)
    },
    async writePartial() {
      throw unsupported("chunk upload");
    },
    async commitPartial() {
      throw unsupported("chunk commit");
    },
    async discardPartial() {
      /* nothing is kept apart: a link either lands the whole object or nothing */
    },
    async put(companyId, sha256, bytes, areaId) {
      // A file the server itself received (a job file, the model file, a studio file; owner 8): one whole PUT with the server's role,
      // under the same key and with the same two guards an upload link signs: the SHA-256 (the bucket refuses other bytes) and
      // if-none-match: * (never a second, billed version of an original in the versioned bucket).
      const actual = createHash("sha256").update(bytes).digest("hex");
      if (actual !== sha256) throw new HashMismatchError(sha256, actual);
      const key = photoKey(companyId, sha256, areaId);
      // 409 ConditionalRequestConflict: another conditional PUT to this key (the same file sent twice at once) was still under way.
      // It is tried again once, after a short wait; the second answer is 200, or 412 once the other write landed.
      for (let attempt = 1; ; attempt++) {
        try {
          await client.send(
            new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentLength: bytes.length, ChecksumSHA256: sha256ToBase64(sha256), IfNoneMatch: "*" }),
          );
          break;
        } catch (error) {
          if (isConditionalConflict(error) && attempt < 2) {
            await new Promise((resolve) => setTimeout(resolve, CONFLICT_RETRY_MS));
            continue;
          }
          if (!isPreconditionFailed(error)) throw error;
          // 412: an object is already under this key. The key is the bytes' own SHA-256, so it is these bytes; the bucket's word is checked all the same.
          const there = await stat(key);
          if (!there || there.sha256 !== sha256 || there.size !== bytes.length) throw new Error(`blob store: the object at ${key} does not match its SHA-256`);
          break;
        }
      }
      return key;
    },
    async size(key) {
      try {
        const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return Number(head.ContentLength);
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },
    async delete(key) {
      const existed = (await this.size(key)) !== null;
      // The bucket is versioned: a plain delete only adds a delete marker and the bytes stay as a noncurrent version.
      // So every version and delete marker of this one key is removed by its version id (Carson, 2026-12-16: "Delete files too").
      // Only the sample job's Remove calls this (server/sample-job.ts); the app's other routes never delete a file.
      let keyMarker: string | undefined;
      let versionIdMarker: string | undefined;
      for (;;) {
        const page = await client.send(new ListObjectVersionsCommand({ Bucket: bucket, Prefix: key, KeyMarker: keyMarker, VersionIdMarker: versionIdMarker }));
        // Prefix matches longer keys too: only the exact key is touched.
        const found = [...(page.Versions ?? []), ...(page.DeleteMarkers ?? [])].filter((v) => v.Key === key && v.VersionId);
        for (let i = 0; i < found.length; i += 1000) {
          const out = await client.send(
            new DeleteObjectsCommand({ Bucket: bucket, Delete: { Quiet: true, Objects: found.slice(i, i + 1000).map((v) => ({ Key: key, VersionId: v.VersionId! })) } }),
          );
          if (out.Errors?.length) throw new Error(`blob store: ${out.Errors.length} version(s) of ${key} were not deleted (${out.Errors[0]!.Code ?? "error"})`);
        }
        if (!page.IsTruncated) break;
        keyMarker = page.NextKeyMarker;
        versionIdMarker = page.NextVersionIdMarker;
      }
      return existed;
    },
    stat,
    read: (key) => read(key),
    async readHead(key, bytes) {
      const chunks: Buffer[] = [];
      for await (const part of read(key, { start: 0, end: Math.max(0, bytes - 1) })) chunks.push(part as Buffer);
      return Buffer.concat(chunks);
    },
    async uploadLink({ companyId, sha256, sizeBytes, mime, areaId }): Promise<UploadLink> {
      // The key is built here from the company the session names, never from anything the phone sent.
      const key = photoKey(companyId, sha256, areaId);
      const checksum = sha256ToBase64(sha256);
      const expiresIn = uploadLinkLifeSeconds();
      const url = await getSignedUrl(
        client,
        new PutObjectCommand({ Bucket: bucket, Key: key, ContentLength: sizeBytes, ContentType: mime, ChecksumSHA256: checksum, IfNoneMatch: "*" }),
        {
          expiresIn,
          // By default the presigner moves x-amz-* headers into the query string, where the bucket would not enforce
          // them. Keep the checksum a signed header, and sign the size and type with it.
          unhoistableHeaders: new Set(["x-amz-checksum-sha256"]),
          signableHeaders: new Set(["content-length", "content-type", "if-none-match"]),
        },
      );
      return {
        method: "PUT",
        url,
        // Content-Length is set by the browser from the body; it is signed and must equal contentLength.
        // If-None-Match: * keeps a re-upload of an existing photo from storing a second (billed) version in the versioned
        // bucket: the bucket answers 412, which the phone reads as "already there" and goes on to confirm.
        headers: { "content-type": mime, "x-amz-checksum-sha256": checksum, "if-none-match": "*" },
        contentLength: sizeBytes,
        expiresAt: new Date(now().getTime() + expiresIn * 1000).toISOString(),
      };
    },
  };
}
